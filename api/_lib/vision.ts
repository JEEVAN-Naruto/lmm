// Shared Vision OCR pipeline used by BOTH the local Express server (server.ts)
// and the Vercel serverless functions (api/health.ts, api/ai/analyze-labels.ts).
//
// Key capabilities:
// 1. Unlimited (N) image support: chunks N images into high-attention batches (≤2 images
//    and ≤2.6 MB per API call, auto-splitting to single-image if a provider returns 413),
//    so every single packaging photo gets full visual resolution and dedicated output tokens.
// 2. Multi-provider automatic fallback: Groq -> OpenRouter -> Google Gemini -> offline OCR. Keys live in .env only.
// 3. Empirical Text + Graphical Mark Extraction: detects printed fine print, rotated/inkjet
//    batch/MRP/date stamps, AND visual compliance marks (Green Veg circle, Brown Non-Veg
//    triangle, stylized FSSAI emblem, +F fortification mark, Barcode, QR code).
// 4. Deterministic Verbatim Recovery Pass: maps alias field names and cross-checks verbatim
//    raw_ocr transcripts so declarations physically read on the image are never lost as
//    `not_observed`.

import fs from 'node:fs';
import path from 'node:path';
import { runOfflineNativeOcrBatch, normalizePackagingOcrText } from './localOcr.js';
import { DATA_DIR } from './paths.js';
import { detectDietaryMark, ENHANCEMENT_VERSION, orientUpright, prepareImage, sha256, visionCopy } from './enhance.js';
import { ocrPage, readability } from './tesseractOcr.js';
import {
  attachEvidence,
  finishFields,
  readCropsLocally,
  refineFields,
  type CropReader,
  type EvidenceImage,
} from './extraction.js';
import type { ImageProcessingRecord, NormalizedBox } from '../../src/types/index.js';

export type VisionProvider = 'local_vision' | 'local_ocr' | 'groq' | 'openrouter' | 'gemini';

export interface VisionProviderConfig {
  provider: VisionProvider;
  apiKey: string;
  endpoint: string;
  model: string;
  source: 'local' | 'env';
}

interface InputImage {
  id?: string;
  image_type: string;
  image_url: string;
  file_name?: string;
  physically_illegible?: boolean;
}

interface ResolvedImage extends EvidenceImage {
  mimeType: string;
  data: string;
  globalIndex: number;
  physicallyIllegible?: boolean;
  damaged?: boolean;
}

interface ProviderAttempt {
  provider: VisionProvider;
  source: 'local' | 'env';
  model: string;
  status?: number;
  kind: 'auth' | 'quota' | 'model' | 'payload' | 'timeout' | 'format' | 'other';
  message: string;
}

export interface PipelineResponse {
  status: number;
  body: any;
}

const PLACEHOLDER_KEYS = new Set([
  'MY_GROQ_API_KEY',
  'YOUR_GROQ_API_KEY',
  'YOUR_OPENROUTER_API_KEY',
  'MY_GEMINI_API_KEY',
  'YOUR_GEMINI_API_KEY',
]);

const ENDPOINTS: Record<VisionProvider, string> = {
  local_vision: 'http://127.0.0.1:11434/v1/chat/completions',
  local_ocr: 'local://native-os-ocr',
  groq: 'https://api.groq.com/openai/v1/chat/completions',
  openrouter: 'https://openrouter.ai/api/v1/chat/completions',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
};

const PROVIDER_LABEL: Record<VisionProvider, string> = {
  local_vision: 'Local Vision LLM (Ollama / LM Studio)',
  local_ocr: 'Built-in Offline Local OCR',
  groq: 'Groq',
  openrouter: 'OpenRouter',
  gemini: 'Google Gemini',
};

export function isOfflineOnlyMode(): boolean {
  return process.env.OFFLINE_MODE !== 'false';
}

const REQUEST_TIMEOUT_MS = 90_000;
const MAX_IMAGES_PER_BATCH = 5;
const MAX_BATCH_BASE64_CHARS = 3_400_000;

function maxTokensFor(provider: VisionProvider): number {
  switch (provider) {
    case 'gemini':
      return 8192; // Gemini 2.5 Flash counts thinking tokens toward max_tokens
    case 'openrouter':
      return 3000; // Fits within modest credit balances without pre-check rejection
    case 'local_vision':
    case 'local_ocr':
    case 'groq':
    default:
      return 4096;
  }
}

function cleanKey(raw?: string | null): string | null {
  const trimmed = typeof raw === 'string' ? raw.trim().replace(/^["']|["']$/g, '') : '';
  if (!trimmed || PLACEHOLDER_KEYS.has(trimmed)) return null;
  return trimmed;
}

function modelFor(provider: VisionProvider): string {
  const pick = (v: string | undefined, d: string) => (v && v.trim()) || d;
  switch (provider) {
    case 'local_vision':
      return pick(process.env.LOCAL_VISION_MODEL, 'qwen2.5vl:7b');
    case 'local_ocr':
      return process.platform === 'win32'
        ? 'windows-native-winrt-ocr (Offline)'
        : 'tesseract-wasm (Offline)';
    case 'groq':
      return pick(process.env.GROQ_MODEL, 'qwen/qwen3.8-27b');
    case 'openrouter':
      return pick(process.env.OPENROUTER_MODEL, 'google/gemini-3.8-flash');
    case 'gemini':
      return pick(process.env.GEMINI_MODEL, 'gemini-3.5-flash-lite');
  }
}

function makeConfig(
  provider: VisionProvider,
  apiKey: string,
  source: 'local' | 'env',
  endpointOverride?: string,
  modelOverride?: string
): VisionProviderConfig {
  return {
    provider,
    apiKey,
    endpoint: endpointOverride || ENDPOINTS[provider],
    model: modelOverride || modelFor(provider),
    source,
  };
}

export function getProviderChain(
  localVisionEndpoint?: string | null,
  localVisionModel?: string | null,
  forceOffline = false
): VisionProviderConfig[] {
  const chain: VisionProviderConfig[] = [];
  const offlineOnly = forceOffline || isOfflineOnlyMode();

  // 1. Optional local Multimodal Vision LLM on localhost (Ollama :11434 or LM Studio :1234)
  const localUrl = (localVisionEndpoint || process.env.LOCAL_VISION_URL || '').trim();
  if (localUrl) {
    const normalizedEndpoint = localUrl.endsWith('/chat/completions')
      ? localUrl
      : `${localUrl.replace(/\/+$/, '')}/v1/chat/completions`;
    chain.push(
      makeConfig(
        'local_vision',
        process.env.LOCAL_VISION_API_KEY || 'local-offline',
        'local',
        normalizedEndpoint,
        (localVisionModel || process.env.LOCAL_VISION_MODEL || 'qwen2.5vl:7b').trim()
      )
    );
  }

  // 2. Cloud providers are ONLY included if OFFLINE_MODE=false is explicitly requested
  if (!offlineOnly) {
    const groq = cleanKey(process.env.GROQ_API_KEY);
    if (groq) chain.push(makeConfig('groq', groq, 'env'));

    const openrouter = cleanKey(process.env.OPENROUTER_API_KEY);
    if (openrouter) chain.push(makeConfig('openrouter', openrouter, 'env'));

    const gemini = cleanKey(process.env.GEMINI_API_KEY);
    if (gemini) chain.push(makeConfig('gemini', gemini, 'env'));
  }

  // 3. Always-ready zero-network offline OCR. It never fails over, so it must come last.
  chain.push(makeConfig('local_ocr', 'offline-native-ocr', 'local'));

  return chain;
}

export function getHealthPayload() {
  const envChain = getProviderChain();
  const configured = (p: VisionProvider) => envChain.some((c) => c.provider === p);
  const primary = envChain[0];
  const offlineOnly = isOfflineOnlyMode();
  return {
    status: 'ok',
    offline_mode: offlineOnly,
    local_ocr_ready: true,
    groq_configured: configured('groq'),
    gemini_configured: configured('gemini'),
    provider: primary?.provider || 'local_ocr',
    model: primary?.model || modelFor('local_ocr'),
    providers_configured: envChain.map((c) => ({ provider: c.provider, model: c.model })),
    timestamp: new Date().toISOString(),
  };
}

async function resolveImagePart(img: InputImage, globalIndex: number): Promise<ResolvedImage | null> {
  const url = img?.image_url;
  if (typeof url !== 'string' || !url) return null;

  if (url.startsWith('data:')) {
    const base64Matches = url.match(/^data:([a-zA-Z0-9/+.-]+);base64,(.+)$/);
    if (base64Matches) {
      return {
        mimeType: base64Matches[1],
        data: base64Matches[2],
        imageType: img.image_type || 'other',
        imageId: img.id,
        globalIndex,
      };
    }
    const utf8SvgMatches = url.match(/^data:(image\/svg\+xml)(?:;utf8|,)(.+)$/i);
    if (utf8SvgMatches) {
      const decoded = decodeURIComponent(utf8SvgMatches[2].replace(/^,/, ''));
      return {
        mimeType: 'image/svg+xml',
        data: Buffer.from(decoded, 'utf8').toString('base64'),
        imageType: img.image_type || 'other',
        imageId: img.id,
        globalIndex,
      };
    }
  }

  // Resolve locally stored /uploads/... files directly from disk without network calls
  if (url.startsWith('/uploads/')) {
    const rel = url.replace(/^\/uploads\//, '');
    const diskPath = path.join(DATA_DIR, 'uploads', rel);
    if (fs.existsSync(diskPath)) {
      const buf = fs.readFileSync(diskPath);
      const ext = path.extname(diskPath).toLowerCase();
      const mimeType =
        ext === '.png'
          ? 'image/png'
          : ext === '.webp'
          ? 'image/webp'
          : ext === '.svg'
          ? 'image/svg+xml'
          : 'image/jpeg';
      return {
        mimeType,
        data: buf.toString('base64'),
        imageType: img.image_type || 'other',
        imageId: img.id,
        globalIndex,
      };
    }
  }

  if (
    !isOfflineOnlyMode() &&
    (url.startsWith('http://') || url.startsWith('https://'))
  ) {
    try {
      const resp = await fetch(url);
      if (resp.ok) {
        const mimeType = resp.headers.get('content-type') || 'image/jpeg';
        const buffer = await resp.arrayBuffer();
        return {
          mimeType,
          data: Buffer.from(buffer).toString('base64'),
          imageType: img.image_type || 'other',
          imageId: img.id,
          globalIndex,
        };
      }
    } catch (e) {
      console.warn('Failed to fetch remote image URL:', url, e);
    }
  }

  return null;
}

/** Splits N resolved images into compact high-attention batches (≤2 images, ≤2.6 MB base64). */
function chunkImagesIntoBatches(images: ResolvedImage[]): ResolvedImage[][] {
  const batches: ResolvedImage[][] = [];
  let current: ResolvedImage[] = [];
  let currentChars = 0;

  for (const img of images) {
    const len = img.data.length;
    if (
      current.length >= MAX_IMAGES_PER_BATCH ||
      (current.length > 0 && currentChars + len > MAX_BATCH_BASE64_CHARS)
    ) {
      batches.push(current);
      current = [];
      currentChars = 0;
    }
    current.push(img);
    currentChars += len;
  }
  if (current.length > 0) batches.push(current);
  return batches;
}

// Canonical field definitions so the LLM returns consistent keys and UI categories
const CANONICAL_FIELD_META: Record<string, { name: string; category: string }> = {
  product_name: { name: 'Product Name', category: 'Product Identity' },
  brand: { name: 'Brand Name', category: 'Product Identity' },
  generic_name: { name: 'Generic / Common Commodity Name', category: 'Product Identity' },
  product_variant: { name: 'Product Variant / Flavour', category: 'Product Identity' },
  net_quantity: { name: 'Net Quantity Declaration', category: 'Quantity' },
  net_quantity_value: { name: 'Net Quantity Numeric Value', category: 'Quantity' },
  net_quantity_unit: { name: 'Net Quantity Metric Unit', category: 'Quantity' },
  mrp: { name: 'Maximum Retail Price (MRP)', category: 'Pricing' },
  mrp_currency: { name: 'MRP Currency Symbol', category: 'Pricing' },
  price_text: { name: 'Complete MRP & Tax Inclusion Text', category: 'Pricing' },
  unit_sale_price: { name: 'Unit Sale Price (USP)', category: 'Pricing' },
  manufacturer_name: { name: 'Manufacturer Name', category: 'Manufacturer' },
  manufacturer_address: { name: 'Manufacturer Complete Address', category: 'Manufacturer' },
  packer_name: { name: 'Packer / Marketed By Name', category: 'Manufacturer' },
  packer_address: { name: 'Packer / Marketed By Address', category: 'Manufacturer' },
  importer_name: { name: 'Importer Name', category: 'Manufacturer' },
  importer_address: { name: 'Importer Address', category: 'Manufacturer' },
  country_of_origin: { name: 'Country of Origin', category: 'Country of Origin' },
  consumer_care_name: { name: 'Consumer Care Officer / Cell', category: 'Consumer Care' },
  consumer_care_contact: { name: 'Consumer Care Phone & Email', category: 'Consumer Care' },
  consumer_care_address: { name: 'Consumer Care Postal Address', category: 'Consumer Care' },
  manufacturing_date: { name: 'Date of Manufacture (Mfd / Mfg)', category: 'Dates & Batch' },
  packing_date: { name: 'Date of Packing (Pkd)', category: 'Dates & Batch' },
  best_before: { name: 'Best Before Declaration', category: 'Dates & Batch' },
  expiry_date: { name: 'Expiry / Use By Date', category: 'Dates & Batch' },
  batch_number: { name: 'Batch / Lot / Code Number', category: 'Dates & Batch' },
  barcode: { name: 'Barcode / GTIN / EAN', category: 'Identification & Codes' },
  qr_code: { name: 'QR Code', category: 'Identification & Codes' },
  license_numbers: { name: 'Statutory License / BIS / ISI Numbers', category: 'Identification & Codes' },
  other_visible_declarations: { name: 'Other Visible Label Declarations', category: 'Other Declarations' },
  fssai_license_number: { name: 'FSSAI 14-Digit License / Registration No.', category: 'FSSAI Food Labelling' },
  fssai_logo: { name: 'FSSAI Logo / Emblem', category: 'FSSAI Food Labelling' },
  veg_nonveg_symbol: { name: 'Vegetarian / Non-Vegetarian Symbol', category: 'FSSAI Food Labelling' },
  ingredients_list: { name: 'Ingredients List', category: 'FSSAI Food Labelling' },
  nutritional_information: { name: 'Nutritional Information Panel', category: 'FSSAI Food Labelling' },
  allergen_declaration: { name: 'Allergen Information / Contains Statement', category: 'FSSAI Food Labelling' },
  use_by_date: { name: 'FSSAI Use By / Expiry Date', category: 'FSSAI Food Labelling' },
  fortification_logo: { name: 'Food Fortification (+F) Logo', category: 'FSSAI Food Labelling' },
};

const FIELD_KEY_ALIASES: Record<string, string> = {
  common_name: 'generic_name',
  commodity_name: 'generic_name',
  net_wt: 'net_quantity',
  net_weight: 'net_quantity',
  net_vol: 'net_quantity',
  net_volume: 'net_quantity',
  net_content: 'net_quantity',
  net_contents: 'net_quantity',
  quantity: 'net_quantity',
  retail_sale_price: 'mrp',
  maximum_retail_price: 'mrp',
  mrp_text: 'price_text',
  usp: 'unit_sale_price',
  manufacturer: 'manufacturer_name',
  mfr_name: 'manufacturer_name',
  manufactured_by: 'manufacturer_name',
  mfr_address: 'manufacturer_address',
  packer: 'packer_name',
  packed_by: 'packer_name',
  marketed_by: 'packer_name',
  marketer_name: 'packer_name',
  marketer_address: 'packer_address',
  importer: 'importer_name',
  imported_by: 'importer_name',
  origin: 'country_of_origin',
  made_in: 'country_of_origin',
  consumer_care: 'consumer_care_contact',
  customer_care: 'consumer_care_contact',
  customer_care_contact: 'consumer_care_contact',
  helpline: 'consumer_care_contact',
  phone: 'consumer_care_contact',
  email: 'consumer_care_contact',
  mfg_date: 'manufacturing_date',
  mfd_date: 'manufacturing_date',
  date_of_manufacture: 'manufacturing_date',
  pkd_date: 'packing_date',
  date_of_packing: 'packing_date',
  exp_date: 'expiry_date',
  shelf_life: 'best_before',
  lot_number: 'batch_number',
  lot_no: 'batch_number',
  batch_no: 'batch_number',
  gtin: 'barcode',
  ean: 'barcode',
  fssai_licence_number: 'fssai_license_number',
  fssai_number: 'fssai_license_number',
  fssai_no: 'fssai_license_number',
  fssai: 'fssai_license_number',
  veg_symbol: 'veg_nonveg_symbol',
  food_type_symbol: 'veg_nonveg_symbol',
  dietary_symbol: 'veg_nonveg_symbol',
  veg_non_veg: 'veg_nonveg_symbol',
  ingredients: 'ingredients_list',
  ingredient_list: 'ingredients_list',
  nutrition_facts: 'nutritional_information',
  nutrition_information: 'nutritional_information',
  nutrition_panel: 'nutritional_information',
  allergens: 'allergen_declaration',
  allergen_info: 'allergen_declaration',
};

const FSSAI_FIELD_KEYS_SET = new Set([
  'fssai_license_number',
  'fssai_logo',
  'veg_nonveg_symbol',
  'ingredients_list',
  'nutritional_information',
  'allergen_declaration',
  'use_by_date',
  'fortification_logo',
]);

const SYSTEM_INSTRUCTION = `You are a high-precision visual inspection & OCR extraction engine for Indian packaged commodities (Legal Metrology Packaged Commodities Rules, 2011 & FSSAI Labelling and Display Regulations, 2020).

CRITICAL VISUAL INSPECTION RULES:
1. Inspect EVERY corner of EVERY supplied image carefully — including tiny 6pt back-panel fine print, multi-column addresses, nutrition tables, crimped pouch seams, bottle caps/necks, sideways/90°-rotated margin text, and black inkjet / dot-matrix / laser-etched dynamic stamps!
2. COMBINE STATIC LABELS WITH STAMPED VALUES: Indian packages frequently print static headings like "M.R.P. ₹ (Incl. of all taxes):" or "Net Wt.:" or "Batch No. / Mfd. / Use By: See coding area" in one spot and stamp the dynamic numbers ("₹ 40.00", "12/2025", "B2409") nearby in inkjet font. Always link them together! Put the numeric price in "mrp" AND the full combined phrase (including "MRP", currency symbol, price, and "(Incl. of all taxes)" if printed on the label) in "price_text".
3. INSPECT GRAPHICAL SYMBOLS AS WELL AS TEXT:
   - "veg_nonveg_symbol": Look for the Indian square dietary mark! A green filled circle inside a green square outline = "Green circle in green square (Vegetarian)". A brown/reddish-brown filled triangle (or circle) inside a square = "Brown triangle in brown square (Non-Vegetarian)".
   - "fssai_logo": Look for the stylized cursive "fssai" logo/wordmark (usually printed right above or beside the 14-digit license number). If visible, set value to "FSSAI logo visible".
   - "barcode": Look for vertical 1D barcode bars; transcribe the digits printed beneath them if readable (e.g. "8901234567890"), or "Barcode bars visible" if digits are cropped.
   - "qr_code": Look for a 2D square QR matrix; set value to "QR code visible" if present.
   - "fortification_logo": Look for the square "+F" fortified food mark if present.
4. NEVER HALLUCINATE: Never invent values that are not visually present in the image(s). Only mark a field "not_observed" after thoroughly checking all supplied image regions, tables, stamps, and graphical icons and confirming it is genuinely absent from these specific photo(s).
5. EXHAUSTIVE RAW OCR: In "raw_ocr", transcribe EVERY visible line, table row, address, number, and inkjet stamp from each image verbatim.
6. LOCATE EVERY VALUE: for each field give "bbox" as [x_min, y_min, x_max, y_max] integers from 0 to 1000 relative to that image's width and height, tightly enclosing the printed evidence, plus "image_index" (0-based position in this batch).
7. TRANSCRIBE, DO NOT JUDGE: never state whether anything is compliant, missing by law, or a violation. If characters are illegible, copy only what you can read and use status "unclear".
8. Return ONLY a single valid JSON object with no markdown fences and no commentary.`;

function buildBatchUserPrompt(inspectionId: string, batch: ResolvedImage[], totalImages: number): string {
  const imageLines = batch
    .map(
      (img, idx) =>
        `Batch Image ${idx + 1} (Global Photo #${img.globalIndex + 1} of ${totalImages}): face="${img.imageType}", id="${img.imageId || img.globalIndex}"`
    )
    .join('\n');

  return `Inspect these ${batch.length} packaging photo(s) thoroughly (Inspection ID: ${inspectionId || 'SCAN'}):
${imageLines}

STEP 1 — Full Verbatim Raw OCR ("raw_ocr"):
For each image in this batch, transcribe ALL visible text, stamps, numbers, nutrition rows, addresses, and symbols verbatim.

STEP 2 — Commodity Identification ("commodity_identification"):
Classify into category: BEVERAGES | FOOD | PERSONAL_CARE | HOUSEHOLD | COSMETICS | ELECTRICAL_CONSUMER_GOODS | STATIONERY | TEXTILES | PHARMACEUTICAL_RELATED | OTHER.
Extract product_name, brand, generic_name (common commodity name, e.g. "Potato Chips", "Instant Noodles", "Carbonated Water", "Refined Sunflower Oil"), product_variant, subcategory, package_type, confidence (0.0-1.0), category_status ("identified" | "needs_review").

STEP 3 — Extract Observed Declarations ("fields"):
IMPORTANT: Include ONLY fields that are VISIBLY PRESENT (or partially visible / unclear) in these photo(s) — OMIT fields that are completely absent (the server automatically marks omitted canonical keys as "not_observed").
Use these exact canonical field_keys whenever visible:
- Product Identity: product_name, brand, generic_name, product_variant
- Quantity: net_quantity (with unit, e.g. "200 g", "1 L"), net_quantity_value, net_quantity_unit
- Pricing: mrp (numeric, e.g. "50.00"), mrp_currency ("₹" or "Rs."), price_text (complete MRP line including "(Inclusive of all taxes)" / "(Incl. of all taxes)" if printed), unit_sale_price
- Manufacturer / Packer / Importer: manufacturer_name, manufacturer_address (street, city, state, PIN, country), packer_name, packer_address, importer_name, importer_address
- Origin: country_of_origin
- Consumer Care: consumer_care_name, consumer_care_contact (all customer care phone/toll-free numbers AND emails), consumer_care_address
- Dates & Batch: manufacturing_date, packing_date, best_before, expiry_date, batch_number
- Codes & Licenses: barcode, qr_code, license_numbers, other_visible_declarations
- FSSAI Food Labelling (category MUST be "FSSAI Food Labelling"): fssai_license_number (all 14 digits), fssai_logo, veg_nonveg_symbol, ingredients_list, nutritional_information (all nutrients + values), allergen_declaration, use_by_date, fortification_logo

Each entry in "fields":
{ "field_key": string, "value": string, "status": "clearly_detected" | "partially_detected" | "unclear", "confidence": number, "evidence_text": string (verbatim), "image_index": number, "bbox": [x_min, y_min, x_max, y_max] }

Return exact JSON shape:
{
  "commodity_identification": { "category": "", "subcategory": "", "product_name": "", "brand": "", "generic_name": "", "product_variant": "", "package_type": "", "confidence": 0.95, "category_status": "identified", "notes": "" },
  "overall_readability": "high",
  "conflict_detected": false,
  "conflicts_summary": [],
  "notes": "",
  "raw_ocr": [{ "image_index": 0, "image_type": "front", "raw_text": "", "detected_elements_count": 10 }],
  "fields": []
}`;
}

class ProviderError extends Error {
  constructor(public kind: ProviderAttempt['kind'], message: string, public status?: number) {
    super(message);
  }
}

function classifyHttpError(status: number, message: string): ProviderAttempt['kind'] {
  const m = message.toLowerCase();
  if (status === 413 || m.includes('entity too large') || m.includes('payload too large') || m.includes('too many images')) {
    return 'payload';
  }
  if (status === 401 || status === 403 || m.includes('invalid api key') || m.includes('api key not valid') || m.includes('unauthorized')) {
    return 'auth';
  }
  if (status === 429 || status === 402 || m.includes('quota') || m.includes('rate limit') || m.includes('resource_exhausted') || m.includes('more credits')) {
    return 'quota';
  }
  if (
    status === 404 ||
    m.includes('no longer available') ||
    m.includes('model_not_found') ||
    m.includes('does not exist') ||
    m.includes('not found') ||
    m.includes('decommissioned') ||
    m.includes('no endpoints') ||
    m.includes('does not support image')
  ) {
    return 'model';
  }
  return 'other';
}

function parseModelJson(content: string): any {
  let text = content.trim().replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();

  const tryParse = (raw: string) => {
    try {
      return JSON.parse(raw);
    } catch {
      const repaired = raw
        .replace(/,\s*([}\]])/g, '$1')
        .replace(/[\u0000-\u0019]+/g, ' ');
      return JSON.parse(repaired);
    }
  };

  try {
    return tryParse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return tryParse(text.slice(start, end + 1));
    }
    throw new Error('Model output was not valid JSON.');
  }
}

async function callSingleBatch(
  cfg: VisionProviderConfig,
  batch: ResolvedImage[],
  inspectionId: string,
  totalImages: number,
  maxTokensOverride?: number
): Promise<any> {
  // 100% Offline Local Native OCR path (zero external HTTP calls)
  if (cfg.provider === 'local_ocr') {
    const localResult = await runOfflineNativeOcrBatch(
      batch.map((img) => ({
        mimeType: img.mimeType,
        base64Data: img.data,
        imageType: img.imageType,
        imageId: img.imageId,
        globalIndex: img.globalIndex,
        page: img.page,
        dietaryMark: img.dietaryMark?.kind ?? null,
      }))
    );
    cfg.model = localResult.model_name;
    return localResult;
  }

  const userPrompt = buildBatchUserPrompt(inspectionId, batch, totalImages);
  const parsed = await chatJson(
    cfg,
    SYSTEM_INSTRUCTION,
    batch.map((img) => `data:${img.mimeType};base64,${img.data}`),
    userPrompt,
    maxTokensOverride
  );
  if (!Array.isArray(parsed.fields) && !Array.isArray(parsed.raw_ocr)) {
    throw new ProviderError('format', 'Model did not return structured declaration fields.');
  }
  return parsed;
}

/** One vision chat request that must answer with a JSON object. */
async function chatJson(
  cfg: VisionProviderConfig,
  system: string,
  imageUrls: string[],
  userPrompt: string,
  maxTokensOverride?: number
): Promise<any> {
  const maxTokens = maxTokensOverride ?? maxTokensFor(cfg.provider);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${cfg.apiKey}`,
  };
  if (cfg.provider === 'openrouter') {
    headers['HTTP-Referer'] =
      process.env.APP_URL && !process.env.APP_URL.startsWith('MY_')
        ? process.env.APP_URL
        : 'http://localhost:3000';
    headers['X-Title'] = 'Legal Metrology Compliance Scanner';
  }
  const imageParts = imageUrls.map((url) => ({ type: 'image_url', image_url: { url } }));

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let resp: Response;
  try {
    resp = await fetch(cfg.endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: cfg.model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: [...imageParts, { type: 'text', text: userPrompt }] },
        ],
        temperature: 0.1,
        response_format: { type: 'json_object' },
        max_tokens: maxTokens,
      }),
      signal: controller.signal,
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new ProviderError('timeout', `Request timed out after ${REQUEST_TIMEOUT_MS / 1000}s.`);
    }
    throw new ProviderError('other', err?.message || 'Network error contacting provider.');
  } finally {
    clearTimeout(timeout);
  }

  if (resp.status === 413) {
    throw new ProviderError('payload', 'Request Entity Too Large', 413);
  }

  const rawText = await resp.text().catch(() => '');
  let data: any = {};
  try {
    data = rawText ? JSON.parse(rawText) : {};
  } catch {
    if (!resp.ok) {
      throw new ProviderError(classifyHttpError(resp.status, rawText.slice(0, 180)), rawText.slice(0, 180) || `HTTP ${resp.status}`, resp.status);
    }
  }

  const errPayload = Array.isArray(data) ? data[0]?.error : data?.error;
  if (!resp.ok || errPayload) {
    const message = errPayload?.message || rawText.slice(0, 180) || `HTTP ${resp.status}`;
    // If OpenRouter says max_tokens exceeds remaining credits (e.g. can only afford 2800), retry once with 2200
    if (maxTokens > 2200 && /fewer max_tokens|can only afford/i.test(message)) {
      return chatJson(cfg, system, imageUrls, userPrompt, 2200);
    }
    throw new ProviderError(classifyHttpError(resp.status, message), message, resp.status);
  }

  const content = data?.choices?.[0]?.message?.content;
  if (!content || typeof content !== 'string') {
    throw new ProviderError('format', 'Provider returned an empty response.');
  }

  try {
    const parsed = parseModelJson(content);
    if (parsed && typeof parsed === 'object') return parsed;
  } catch (e: any) {
    throw new ProviderError('format', e?.message || 'Model output was not valid JSON.');
  }
  throw new ProviderError('format', 'Model output was not a JSON object.');
}

const CROP_INSTRUCTION = `You transcribe small crops from Indian package labels. Copy exactly the characters you can see, including captions, currency marks, slashes and spaces. Never correct, complete or guess: if a character is unreadable write "?". Return ONLY JSON: {"readings":[{"index":0,"raw_text":"","confidence":0.0}]} with one entry per image, in order.`;

/** Pass 2 through the same vision model: native-resolution crops, transcription only. */
function llmCropReader(cfg: VisionProviderConfig): CropReader {
  return async (crops) => {
    const out: Array<Array<{ text: string; confidence: number }>> = crops.map(() => []);
    for (let from = 0; from < crops.length; from += MAX_IMAGES_PER_BATCH) {
      const part = crops.slice(from, from + MAX_IMAGES_PER_BATCH);
      const parsed = await chatJson(
        cfg,
        CROP_INSTRUCTION,
        part.map((c) => `data:image/png;base64,${c.image.toString('base64')}`),
        `Transcribe these ${part.length} crop(s).`,
        1024
      );
      for (const r of Array.isArray(parsed.readings) ? parsed.readings : []) {
        const i = Number(r?.index);
        if (Number.isInteger(i) && i >= 0 && i < part.length && typeof r.raw_text === 'string') {
          out[from + i].push({ text: r.raw_text, confidence: Math.max(0, Math.min(0.95, Number(r.confidence) || 0)) });
        }
      }
    }
    return out;
  };
}

/** Model boxes are 0..1000 relative; anything malformed is treated as "no location given". */
function toBox(raw: unknown): NormalizedBox | null {
  if (!Array.isArray(raw) || raw.length !== 4) return null;
  const [x0, y0, x1, y1] = raw.map((n) => Math.min(1000, Math.max(0, Number(n))) / 1000);
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

/** Runs a batch against a provider; if a multi-image batch hits 413, splits into 1-image sub-batches! */
async function runBatchWithSplitFallback(
  cfg: VisionProviderConfig,
  batch: ResolvedImage[],
  inspectionId: string,
  totalImages: number
): Promise<any[]> {
  try {
    const res = await callSingleBatch(cfg, batch, inspectionId, totalImages);
    return [{ batch, extraction: res }];
  } catch (err: any) {
    if (err instanceof ProviderError && err.kind === 'payload' && batch.length > 1) {
      const splitResults: any[] = [];
      for (const single of batch) {
        const subRes = await callSingleBatch(cfg, [single], inspectionId, totalImages);
        splitResults.push({ batch: [single], extraction: subRes });
      }
      return splitResults;
    }
    throw err;
  }
}

const STATUS_RANK: Record<string, number> = {
  clearly_detected: 4,
  partially_detected: 3,
  unclear: 2,
  not_observed: 1,
};

function canonicalizeKey(rawKey: string): string {
  const cleaned = String(rawKey || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return FIELD_KEY_ALIASES[cleaned] || cleaned;
}

/**
 * Merges extraction outputs across all batches (for 1..N images) and performs
 * deterministic verbatim recovery from `raw_ocr` + sibling fields so zero visibly
 * printed declarations are left marked `not_observed`.
 */
function mergeAndEnrichExtractions(
  batchOutputs: Array<{ batch: ResolvedImage[]; extraction: any }>,
  allImages: ResolvedImage[],
  inspectionId: string,
  usedProvider: VisionProviderConfig,
  fallbackAttempts: string[]
) {
  // 1. Collect Raw OCR per global image
  const rawOcrList: Array<{
    image_id?: string;
    image_type: string;
    raw_text: string;
    detected_elements_count: number;
  }> = [];

  for (const { batch, extraction } of batchOutputs) {
    const ocrArr = Array.isArray(extraction?.raw_ocr) ? extraction.raw_ocr : [];
    batch.forEach((img, localIdx) => {
      const item = ocrArr[localIdx] || ocrArr.find((o: any) => o?.image_type === img.imageType) || {};
      rawOcrList.push({
        image_id: img.imageId,
        image_type: img.imageType,
        raw_text: String(item?.raw_text || '').trim(),
        detected_elements_count: Number(item?.detected_elements_count) || 0,
      });
    });
  }

  // 2. Merge Commodity Identification (pick highest-confidence identified, backfill empty props)
  let bestCommodity: any = null;
  for (const { extraction } of batchOutputs) {
    const c = extraction?.commodity_identification;
    if (!c) continue;
    if (!bestCommodity) {
      bestCommodity = { ...c };
      continue;
    }
    const currScore = (c.category_status === 'identified' ? 1 : 0) + (Number(c.confidence) || 0);
    const prevScore =
      (bestCommodity.category_status === 'identified' ? 1 : 0) + (Number(bestCommodity.confidence) || 0);
    if (currScore > prevScore && c.category && c.category !== 'OTHER') {
      bestCommodity = { ...bestCommodity, ...Object.fromEntries(Object.entries(c).filter(([, v]) => v)) };
    } else {
      for (const [k, v] of Object.entries(c)) {
        if (v && !bestCommodity[k]) bestCommodity[k] = v;
      }
    }
  }

  // 3. Merge Fields across batches by canonical key
  const mergedMap = new Map<string, any>();
  const conflicts: string[] = [];

  const upsertField = (rawField: any, fallbackImage?: ResolvedImage, batch?: ResolvedImage[]) => {
    if (!rawField || !rawField.field_key) return;
    const key = canonicalizeKey(rawField.field_key);
    if (!key) return;

    const meta = CANONICAL_FIELD_META[key];
    const valStr =
      rawField.value !== null && rawField.value !== undefined ? String(rawField.value).trim() : '';
    const evStr =
      rawField.evidence_text !== null && rawField.evidence_text !== undefined
        ? String(rawField.evidence_text).trim()
        : '';

    let status: string = ['clearly_detected', 'partially_detected', 'unclear', 'not_observed'].includes(
      rawField.status
    )
      ? rawField.status
      : valStr
      ? 'clearly_detected'
      : 'not_observed';

    // Never leave status as not_observed if the model actually extracted a real value!
    if (status === 'not_observed' && valStr && valStr.toLowerCase() !== 'null' && valStr.toLowerCase() !== 'none') {
      status = 'clearly_detected';
    }

    const effectiveValue = status === 'not_observed' ? null : valStr || evStr || null;
    const effectiveEvidence = status === 'not_observed' ? null : evStr || valStr || null;
    const confidence =
      typeof rawField.confidence === 'number'
        ? rawField.confidence
        : status === 'not_observed'
        ? 0
        : status === 'clearly_detected'
        ? 0.9
        : 0.65;

    const located = batch?.[Number(rawField.image_index)];
    const sourceType = located?.imageType || rawField.source_image_type || fallbackImage?.imageType || 'other';
    const matchingImg =
      located ||
      allImages.find((img) => img.imageId && img.imageId === rawField.source_image_id) ||
      allImages.find((img) => img.imageType === sourceType) ||
      fallbackImage;

    const bbox = toBox(rawField.bbox);
    const candidate = {
      field_key: key,
      field_name: meta?.name || rawField.field_name || key,
      category: FSSAI_FIELD_KEYS_SET.has(key)
        ? 'FSSAI Food Labelling'
        : meta?.category || rawField.category || 'Other Declarations',
      value: effectiveValue,
      status,
      confidence,
      evidence_text: effectiveEvidence,
      source_image_id: matchingImg?.imageId,
      source_image_type: sourceType,
      bbox,
      bbox_original: bbox && matchingImg?.prepared ? matchingImg.prepared.toOriginal(bbox) : bbox,
      observations_by_image: Array.isArray(rawField.observations_by_image)
        ? [...rawField.observations_by_image]
        : effectiveValue
        ? [{ image_type: sourceType, observed_value: effectiveValue, status, evidence_text: effectiveEvidence }]
        : [],
      notes: rawField.notes,
    };

    const existing = mergedMap.get(key);
    if (!existing) {
      mergedMap.set(key, candidate);
      return;
    }

    // Combine observations across faces
    const combinedObs = [...(existing.observations_by_image || []), ...(candidate.observations_by_image || [])];

    // Special complementary merge for price_text & consumer_care_contact (e.g. template on one face, stamp/email on another)
    if (
      (key === 'price_text' || key === 'consumer_care_contact') &&
      existing.value &&
      candidate.value &&
      !String(existing.value).toLowerCase().includes(String(candidate.value).toLowerCase()) &&
      !String(candidate.value).toLowerCase().includes(String(existing.value).toLowerCase())
    ) {
      existing.value = `${existing.value} | ${candidate.value}`;
      existing.evidence_text = `${existing.evidence_text || ''} | ${candidate.evidence_text || ''}`.trim();
      existing.status = 'clearly_detected';
      existing.confidence = Math.max(existing.confidence, candidate.confidence);
      existing.observations_by_image = combinedObs;
      return;
    }

    const existingRank = STATUS_RANK[existing.status] || 0;
    const candidateRank = STATUS_RANK[candidate.status] || 0;

    if (
      candidateRank > existingRank ||
      (candidateRank === existingRank &&
        candidate.confidence > existing.confidence &&
        String(candidate.value || '').length >= String(existing.value || '').length)
    ) {
      candidate.observations_by_image = combinedObs;
      mergedMap.set(key, candidate);
    } else {
      existing.observations_by_image = combinedObs;
    }
  };

  for (const { batch, extraction } of batchOutputs) {
    if (Array.isArray(extraction?.conflicts_summary)) {
      conflicts.push(...extraction.conflicts_summary);
    }
    const fieldsArr = Array.isArray(extraction?.fields) ? extraction.fields : [];
    for (const f of fieldsArr) {
      upsertField(f, batch[0], batch);
    }
  }

  // 4. DETERMINISTIC VERBATIM RECOVERY PASS FROM `raw_ocr` + SIBLING FIELDS
  //    Recovers declarations that ARE visibly transcribed in `raw_ocr` or companion fields
  //    when the LLM omitted or marked a specific field `not_observed`.
  const fullOcrCorpus = normalizePackagingOcrText(
    [
      ...rawOcrList.map((r) => r.raw_text),
      ...Array.from(mergedMap.values())
        .filter((f) => f.status !== 'not_observed')
        .map((f) => `${f.value || ''} ${f.evidence_text || ''}`),
    ]
      .filter(Boolean)
      .join('\n')
  );

  const isMissing = (key: string) => {
    const f = mergedMap.get(key);
    return !f || f.status === 'not_observed' || !f.value;
  };

  const recoverField = (key: string, value: string, evidence?: string) => {
    const cleanVal = value.trim();
    if (!cleanVal) return;
    const needle = (evidence || cleanVal).split('\n')[0].trim().toLowerCase();
    const seenIdx = rawOcrList.findIndex((r) => r.raw_text.toLowerCase().includes(needle));
    const seenIn = allImages.find((img) => img.imageId && img.imageId === rawOcrList[seenIdx]?.image_id) || allImages[0];
    upsertField(
      {
        field_key: key,
        value: cleanVal,
        evidence_text: (evidence || cleanVal).trim(),
        status: 'partially_detected',
        confidence: 0.6,
        notes: 'Recovered from the verbatim label transcript; confirm on the pack',
      },
      seenIn
    );
  };

  if (fullOcrCorpus.length > 0) {
    // A. Backfill Product / Brand / Generic Name from commodity_identification if observed
    if (isMissing('product_name') && bestCommodity?.product_name) {
      recoverField('product_name', String(bestCommodity.product_name));
    }
    if (isMissing('brand') && bestCommodity?.brand) {
      recoverField('brand', String(bestCommodity.brand));
    }
    if (isMissing('generic_name') && bestCommodity?.generic_name) {
      recoverField('generic_name', String(bestCommodity.generic_name));
    }

    // B. FSSAI 14-digit license number & FSSAI wordmark/logo
    if (isMissing('fssai_license_number')) {
      const fssaiNearMatch = fullOcrCorpus.match(
        /(?:fssai|lic(?:ense|ence)?\.?\s*no\.?|reg(?:istration)?\.?\s*no\.?)[^0-9]{0,30}((?:\d[\s-]?){13}\d)\b/i
      );
      const standalone14 = fullOcrCorpus.match(/\b([12]\d{13})\b/);
      const matched14 = fssaiNearMatch?.[1] || standalone14?.[1];
      if (matched14 && matched14.replace(/\D/g, '').length === 14) {
        recoverField('fssai_license_number', matched14.replace(/\s+/g, ' '), fssaiNearMatch?.[0] || matched14);
      }
    }
    if (isMissing('fssai_logo') && /\bfssai\b/i.test(fullOcrCorpus)) {
      recoverField('fssai_logo', 'FSSAI emblem / wordmark observed on label', 'fssai');
    }

    // C. Net Quantity (combine value + unit, or extract from raw OCR)
    if (isMissing('net_quantity')) {
      const valF = mergedMap.get('net_quantity_value');
      const unitF = mergedMap.get('net_quantity_unit');
      if (valF?.value && unitF?.value) {
        recoverField('net_quantity', `${valF.value} ${unitF.value}`);
      } else {
        const netMatch = fullOcrCorpus.match(
          /net\s*(?:wt\.?|weight|qty\.?|quantity|content|contents|vol\.?|volume)[\s\r\n:.\-]{0,20}([0-9]+(?:\.[0-9]+)?\s*(?:kg|g|gm|gms|mg|ml|l|ltr|litre|litres|n|u|pcs|pieces|units|pack|packs|tablets|capsules)\b)/i
        );
        if (netMatch?.[1]) {
          recoverField('net_quantity', netMatch[1], netMatch[0]);
        }
      }
    }

    // D. MRP & Tax Inclusion Clause
    const hasTaxClauseInCorpus = /(?:incl\.?|inclusive)\s*of\s*all\s*taxes|all\s*taxes\s*incl/i.test(fullOcrCorpus);
    const mrpBlockMatch = fullOcrCorpus.match(
      /(?:m\.?r\.?p\.?|max(?:imum)?\.?\s*retail\s*price)[\s\S]{0,65}?(?:₹|rs\.?|inr)?\s*([0-9]+(?:\.[0-9]{1,2})?)(?:\s*\/-)?/i
    );
    if (isMissing('mrp') && mrpBlockMatch?.[1]) {
      recoverField('mrp', mrpBlockMatch[1], mrpBlockMatch[0]);
    }
    const existingPriceText = mergedMap.get('price_text');
    const existingMrp = mergedMap.get('mrp');
    if (existingMrp?.value && hasTaxClauseInCorpus) {
      const ptVal = String(existingPriceText?.value || '');
      if (!/(?:incl\.?|inclusive)\s*of\s*all\s*taxes/i.test(ptVal)) {
        const currency = mergedMap.get('mrp_currency')?.value || (/\₹/.test(fullOcrCorpus) ? '₹' : 'Rs.');
        recoverField(
          'price_text',
          `MRP ${currency} ${existingMrp.value} (Incl. of all taxes)`,
          mrpBlockMatch?.[0] || `MRP ${currency} ${existingMrp.value} (Incl. of all taxes)`
        );
      }
    }

    // E. Dates (Mfg / Pkd / Expiry / Best Before) & Batch Number
    if (isMissing('manufacturing_date') && isMissing('packing_date')) {
      const mfgMatch = fullOcrCorpus.match(
        /(?:mfd\.?|mfg\.?|manufactured(?:\s*on)?|pkd\.?|packed(?:\s*on)?|date\s*of\s*(?:mfg|manufacture|packing|packaging))\s*[:\-.,]?\s*((?:[0-3]?\d[\/.\-\s])?(?:0?[1-9]|1[0-2]|jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[\/.\-\s,']*(?:20[2-3]\d|[2-3]\d))/i
      );
      if (mfgMatch?.[1]) {
        recoverField('manufacturing_date', mfgMatch[1], mfgMatch[0]);
      }
    }
    if (isMissing('expiry_date') && isMissing('best_before') && isMissing('use_by_date')) {
      const expMatch = fullOcrCorpus.match(
        /(?:exp(?:iry)?(?:\s*date)?|use\s*by|best\s*before)\s*[:\-.,]?\s*((?:[0-3]?\d[\/.\-\s])?(?:0?[1-9]|1[0-2]|jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[\/.\-\s,']*(?:20[2-3]\d|[2-3]\d)|\d+\s*(?:months?|days?|years?)\s*from\s*[a-z ]+)/i
      );
      if (expMatch?.[1]) {
        recoverField('expiry_date', expMatch[1], expMatch[0]);
      }
    }
    if (isMissing('batch_number')) {
      const batchMatch = fullOcrCorpus.match(
        /\b(?:batch\s*(?:no\.?|number|#)?|lot\s*(?:no\.?|number|#)?)\s*[:.\-]+\s*([A-Z0-9][A-Z0-9\/._-]{2,22})\b/i
      );
      if (batchMatch?.[1] && !/^(see|on|pack|side|bottom|top|cap|mfg|mfd|use|exp)$/i.test(batchMatch[1])) {
        recoverField('batch_number', batchMatch[1], batchMatch[0]);
      }
    }

    // F. Consumer Care Phone & Email
    if (isMissing('consumer_care_contact')) {
      const emails = fullOcrCorpus.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
      const phones =
        fullOcrCorpus.match(/\b(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b|\b1800[\s-]?\d{3}[\s-]?\d{3,5}\b|\b0\d{2,4}[\s-]?\d{6,8}\b/g) ||
        [];
      const combined = Array.from(new Set([...phones, ...emails])).join(', ');
      if (combined) {
        recoverField('consumer_care_contact', combined);
      }
    }

    // G. Manufacturer / Packer / Marketed By
    if (isMissing('manufacturer_name') && isMissing('packer_name') && isMissing('importer_name')) {
      const mfrMatch = fullOcrCorpus.match(
        /(?:manufactured|mfd\.?|packed|pkd\.?|marketed)\s*by\s*[:\-]?\s*([^\n]{5,180}(?:\n[^\n]{5,180})?)/i
      );
      if (mfrMatch?.[1]) {
        recoverField('manufacturer_name', mfrMatch[1].replace(/\s+/g, ' '), mfrMatch[0]);
      }
    }

    // H. Country of Origin (explicit or Indian address with PIN / INDIA)
    if (isMissing('country_of_origin')) {
      const originMatch = fullOcrCorpus.match(
        /(?:country\s*of\s*origin|made\s*in|product\s*of)\s*[:\-]?\s*([A-Za-z ]{3,25})/i
      );
      if (originMatch?.[1]) {
        recoverField('country_of_origin', originMatch[1].trim(), originMatch[0]);
      }
    }

    // I. Ingredients, Nutrition, Allergens, Veg/Non-Veg Text
    if (isMissing('ingredients_list')) {
      const ingMatch = fullOcrCorpus.match(
        /ingredients?\s*[:\-]\s*([^\n]{6,}(?:\n(?!(?:nutritional|nutrition|allergen|storage|manufactured|marketed|packed|m\.?r\.?p|net\s*(?:wt|qty)|fssai|customer|consumer))[^\n]+)*)/i
      );
      if (ingMatch?.[1]) {
        recoverField('ingredients_list', ingMatch[1].replace(/\s+/g, ' '), ingMatch[0]);
      }
    }
    if (isMissing('nutritional_information')) {
      const nutMatch = fullOcrCorpus.match(
        /(?:nutritional\s*information|nutrition\s*facts)[\s\S]{15,750}?(?=\n\s*(?:ingredients|allergen|manufactured|marketed|packed|storage|customer|consumer|fssai|$))/i
      );
      if (nutMatch?.[0] && /energy|kcal|protein|carbohydrate|fat/i.test(nutMatch[0])) {
        recoverField('nutritional_information', nutMatch[0].replace(/\s+/g, ' '), nutMatch[0]);
      }
    }
    if (isMissing('allergen_declaration')) {
      const algMatch = fullOcrCorpus.match(
        /(?:allergen\s*(?:information|advice|warning|declaration)?\s*[:\-]\s*[^\n]+|(?:contains|may\s*contain)\s*[:\-]?\s*(?!added\s*flavou?rs?\b)[^\n]*(?:wheat|gluten|milk|dairy|whey|soy|soya|peanut|groundnut|nut|almond|cashew|walnut|pistachio|egg|fish|crustacean|oat|barley|sulphite|sulfite)[^\n]*)/i
      );
      if (algMatch?.[0]) {
        recoverField('allergen_declaration', algMatch[0].trim(), algMatch[0]);
      }
    }
    if (isMissing('veg_nonveg_symbol')) {
      if (/\b(?:100%\s*veg(?:etarian)?|vegetarian\s*food|green\s*dot)\b/i.test(fullOcrCorpus)) {
        recoverField('veg_nonveg_symbol', 'Vegetarian mark / declaration observed');
      } else if (/\b(?:non[\s-]*veg(?:etarian)?|contains\s*egg|contains\s*meat|contains\s*chicken|contains\s*fish)\b/i.test(fullOcrCorpus)) {
        recoverField('veg_nonveg_symbol', 'Non-Vegetarian / Egg declaration observed');
      }
    }
  }

  // Ensure every canonical key has a clean entry in consistent display order
  const orderedFields: any[] = [];
  for (const [key, meta] of Object.entries(CANONICAL_FIELD_META)) {
    const existing = mergedMap.get(key);
    if (existing) {
      orderedFields.push(existing);
      mergedMap.delete(key);
    } else {
      orderedFields.push({
        field_key: key,
        field_name: meta.name,
        category: meta.category,
        value: null,
        status: 'not_observed',
        confidence: 0,
        evidence_text: null,
        source_image_type: 'other',
        observations_by_image: [],
      });
    }
  }
  // Append any extra custom fields observed by the model
  for (const extra of mergedMap.values()) {
    orderedFields.push(extra);
  }

  return {
    id: 'ext-' + Date.now(),
    inspection_id: inspectionId,
    commodity_identification: bestCommodity,
    analyzed_at: new Date().toISOString(),
    model_used: usedProvider.model,
    provider_used: usedProvider.provider,
    key_source: usedProvider.source,
    fallback_attempts: fallbackAttempts,
    images_analyzed_count: allImages.length,
    overall_readability: allImages.some((i) => i.prepared?.quality_tier === 'HARD_REJECT')
      ? 'low'
      : allImages.some((i) => i.prepared?.quality_tier === 'ENHANCE')
        ? 'medium'
        : 'high',
    conflict_detected: conflicts.length > 0,
    conflicts_summary: Array.from(new Set(conflicts)),
    notes: `Analyzed ${allImages.length} label photo(s) across ${batchOutputs.length} high-detail OCR batch(es).`,
    raw_ocr: rawOcrList,
    fields: orderedFields,
    status: 'completed',
  };
}

function summarizeFailure(attempts: ProviderAttempt[]): PipelineResponse {
  const lines = attempts.map(
    (a) => `${PROVIDER_LABEL[a.provider]} [${a.model}]: ${a.message}`
  );
  const allAuth = attempts.every((a) => a.kind === 'auth');
  const anyQuota = attempts.some((a) => a.kind === 'quota');
  const allTimeout = attempts.every((a) => a.kind === 'timeout');

  if (allAuth) {
    return {
      status: 401,
      body: {
        error: 'Invalid API Key',
        code: 'INVALID_API_KEY',
        message: `Every configured vision API key was rejected.\n${lines.join('\n')}`,
        attempts: lines,
      },
    };
  }
  if (allTimeout) {
    return {
      status: 504,
      body: { error: 'Vision analysis timed out', code: 'TIMEOUT', message: `All providers timed out.\n${lines.join('\n')}`, attempts: lines },
    };
  }
  return {
    status: anyQuota ? 429 : 502,
    body: {
      error: anyQuota ? 'Vision API quota exceeded' : 'Vision Extraction Failed',
      code: anyQuota ? 'QUOTA_EXCEEDED' : 'PROVIDER_ERROR',
      message: `All configured vision providers failed.\n${lines.join('\n')}`,
      attempts: lines,
    },
  };
}

/** Full POST /api/ai/analyze-labels pipeline supporting 1..N images. */
export async function runLabelAnalysis(body: any, headers: Record<string, any>): Promise<PipelineResponse> {
  const inspectionId: string = body?.inspection_id || '';
  const images: InputImage[] = Array.isArray(body?.images) ? body.images : [];

  if (images.length === 0) {
    return {
      status: 400,
      body: {
        error: 'No inspection images available',
        code: 'NO_IMAGES',
        message: 'Capture or upload at least one product-label image before starting analysis.',
      },
    };
  }

  const resolvedImages: ResolvedImage[] = [];
  for (let i = 0; i < images.length; i++) {
    const part = await resolveImagePart(images[i], i);
    if (part) resolvedImages.push({ ...part, physicallyIllegible: Boolean(images[i].physically_illegible) });
  }

  if (resolvedImages.length === 0) {
    return {
      status: 400,
      body: {
        error: 'Invalid image data',
        code: 'INVALID_IMAGES',
        message: 'Unable to decode or access any of the provided label images.',
      },
    };
  }

  const localEndpointHeader =
    (typeof headers?.['x-local-vision-url'] === 'string' && headers['x-local-vision-url']) ||
    body?.local_vision_url ||
    null;
  const localModelHeader =
    (typeof headers?.['x-local-vision-model'] === 'string' && headers['x-local-vision-model']) ||
    body?.local_vision_model ||
    null;
  const forceOfflineHeader = String(headers?.['x-force-offline-ocr'] || '').toLowerCase() === 'true';
  const chain = getProviderChain(localEndpointHeader, localModelHeader, forceOfflineHeader);

  const imageProcessing = await runQualityGate(resolvedImages);
  const readable = resolvedImages.filter(
    (img) => !img.damaged && (img.prepared?.quality_tier !== 'HARD_REJECT' || img.physicallyIllegible)
  );
  if (readable.length === 0) {
    return {
      status: 422,
      body: {
        error: 'Every photo needs to be retaken',
        code: 'HARD_REJECT',
        message:
          'No photo is readable. Retake them, or mark a photo "Submit as Physically Illegible Pack" if the label itself is defective.',
        image_processing: imageProcessing,
      },
    };
  }

  const batches = chunkImagesIntoBatches(readable);
  const attempts: ProviderAttempt[] = [];
  const batchOutputs: Array<{ batch: ResolvedImage[]; extraction: any }> = [];
  let primaryUsedProvider: VisionProviderConfig | null = null;

  // Execute batches sequentially with per-batch provider failover!
  // Sequential execution prevents concurrent burst ITPM / in-flight credit locks,
  // and per-batch failover means a large N-photo upload can span providers seamlessly.
  for (const batch of batches) {
    let batchSucceeded = false;
    for (const cfg of chain) {
      if (cfg.provider === 'local_ocr') await readPages(batch);
      try {
        const subOutputs = await runBatchWithSplitFallback(cfg, batch, inspectionId, readable.length);
        batchOutputs.push(...subOutputs);
        if (!primaryUsedProvider) primaryUsedProvider = cfg;
        batchSucceeded = true;
        break;
      } catch (err: any) {
        const kind: ProviderAttempt['kind'] = err instanceof ProviderError ? err.kind : 'other';
        const attempt: ProviderAttempt = {
          provider: cfg.provider,
          source: cfg.source,
          model: cfg.model,
          status: err?.status,
          kind,
          message: err?.message || 'Unknown error',
        };
        attempts.push(attempt);
        console.warn(
          `[vision] ${PROVIDER_LABEL[cfg.provider]} (${cfg.source}, ${cfg.model}) failed [${kind}]: ${attempt.message}`
        );
      }
    }

    if (!batchSucceeded) {
      return summarizeFailure(attempts);
    }
  }

  const usedProvider = primaryUsedProvider || chain[0];
  const result = mergeAndEnrichExtractions(
    batchOutputs,
    readable,
    inspectionId,
    usedProvider,
    attempts.map((a) => `${PROVIDER_LABEL[a.provider]}: ${a.message}`)
  );
  const usedLlm = usedProvider.provider !== 'local_ocr';
  attachEvidence(result.fields, usedLlm ? [] : readable);
  try {
    await refineFields(result.fields, readable, usedLlm ? llmCropReader(usedProvider) : readCropsLocally);
  } catch (err: any) {
    // Pass 2 only adds certainty. Without it, values stay below the level that can support a violation.
    console.warn('[vision] Fine pass failed:', err?.message);
    for (const f of result.fields) f.confidence = Math.min(f.confidence, 0.65);
  }
  finishFields(result.fields, readable, usedLlm);
  return { status: 200, body: { ...result, images_analyzed_count: images.length, image_processing: imageProcessing } };
}

/** Stage 2 for every photo: triage, restore when recoverable, and archive the enhanced copy beside the original. */
async function runQualityGate(images: ResolvedImage[]): Promise<ImageProcessingRecord[]> {
  const records: ImageProcessingRecord[] = [];
  for (const img of images) {
    if (img.mimeType.includes('svg')) continue; // vector demo labels carry text directly
    const bytes = Buffer.from(img.data, 'base64');
    let prepared: Awaited<ReturnType<typeof prepareImage>>;
    try {
      prepared = await prepareImage(bytes, img.physicallyIllegible);
    } catch (err: any) {
      // A truncated or corrupt file must not stop the other photos from being read.
      console.warn('[vision] Photo could not be decoded:', err?.message);
      img.damaged = true;
      records.push({
        image_id: img.imageId,
        quality_tier: 'HARD_REJECT',
        metrics: { sharpness: 0, glare_ratio: 0, brightness: 0, contrast: 0 },
        reasons: ['The photo file is damaged'],
        input_sha256: sha256(bytes),
        transforms_applied: [],
      });
      continue;
    }
    if (prepared.quality_tier !== 'HARD_REJECT') {
      try {
        prepared = await orientUpright(prepared, readability);
      } catch (err: any) {
        console.warn('[vision] Orientation check skipped:', err?.message);
      }
    }
    img.prepared = prepared;
    let enhancedUrl: string | undefined;
    if (prepared.enhanced_sha256) {
      const name = `${prepared.enhanced_sha256}.jpg`;
      try {
        const dir = path.join(DATA_DIR, 'uploads', 'enhanced');
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, name), prepared.working);
        enhancedUrl = `/uploads/enhanced/${name}`;
      } catch {
        enhancedUrl = `data:image/jpeg;base64,${prepared.working.toString('base64')}`; // read-only serverless disk
      }
    }
    // The model sees a copy small enough for the provider's request limit; crops later use full resolution.
    img.data = (await visionCopy(prepared.working)).toString('base64');
    img.mimeType = 'image/jpeg';
    records.push({
      image_id: img.imageId,
      quality_tier: prepared.quality_tier,
      metrics: prepared.metrics,
      reasons: prepared.reasons,
      input_sha256: prepared.input_sha256,
      enhanced_sha256: prepared.enhanced_sha256,
      enhanced_url: enhancedUrl,
      enhancement_version: prepared.enhanced_sha256 ? ENHANCEMENT_VERSION : undefined,
      transforms_applied: prepared.transforms_applied,
    });
  }
  return records;
}

async function readPages(images: ResolvedImage[]) {
  await Promise.all(
    images.map(async (img) => {
      if (!img.prepared || img.page) return;
      [img.page, img.dietaryMark] = await Promise.all([ocrPage(img.prepared.working), detectDietaryMark(img.prepared)]);
    })
  );
}
