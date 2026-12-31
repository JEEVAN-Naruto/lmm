import { createWorker } from 'tesseract.js';
import {
  InspectionImage,
  LabelExtractionResult,
  ExtractedDeclarationField,
  CommodityIdentification,
} from '../types';
import { locatePassage, pairRows, type OcrWord } from './evidence';
import { normalizeFieldValue } from './normalizers';
import { ENHANCE_CONFIDENCE_CAP } from './reviewPolicy';

export interface OfflineOcrProgress {
  (stage: string, percent: number): void;
}

const CANONICAL_META: Record<string, { name: string; category: string }> = {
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

/**
 * Browser-only canvas visual inspection:
 * 1. Detects native 1D/2D barcodes via Chromium's offline `BarcodeDetector` API if available.
 * 2. Detects graphical FSSAI Vegetarian (green dot in square) / Non-Vegetarian (brown mark in square)
 *    color clusters surrounded by white padding when no text says "Veg".
 */
async function inspectVisualMarksInBrowser(imageUrl: string): Promise<{
  barcodeValue?: string;
  qrValue?: string;
  vegSymbolGuess?: string;
}> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return {};

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = async () => {
      const out: { barcodeValue?: string; qrValue?: string; vegSymbolGuess?: string } = {};
      try {
        // 1. Offline Chromium BarcodeDetector
        const AnyWin = window as any;
        if (typeof AnyWin.BarcodeDetector === 'function') {
          try {
            const detector = new AnyWin.BarcodeDetector();
            const codes = await detector.detect(img);
            for (const c of codes || []) {
              if (c.format === 'qr_code') {
                out.qrValue = c.rawValue || 'QR code detected';
              } else if (c.rawValue) {
                out.barcodeValue = c.rawValue;
              }
            }
          } catch {
            // BarcodeDetector optional
          }
        }

        // 2. Graphical Veg Green Dot / Brown Non-Veg Mark heuristic scan
        const sampleW = Math.min(480, img.naturalWidth || img.width || 480);
        const scale = sampleW / Math.max(1, img.naturalWidth || img.width || sampleW);
        const sampleH = Math.max(1, Math.round((img.naturalHeight || img.height || 320) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = sampleW;
        canvas.height = sampleH;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, sampleW, sampleH);
          const { data } = ctx.getImageData(0, 0, sampleW, sampleH);
          let fssaiGreenPixels = 0;
          const totalPixels = sampleW * sampleH;
          for (let i = 0; i < data.length; i += 4) {
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];
            // Distinctive FSSAI vegetarian mark green (rich green, low red & blue)
            if (g >= 110 && g > r * 1.65 && g > b * 1.45 && r < 95) {
              fssaiGreenPixels++;
            }
          }
          const ratio = fssaiGreenPixels / Math.max(1, totalPixels);
          // A compact green symbol occupies ~0.02% (full-pouch photo) to 5% (close-up) of a label face
          if (fssaiGreenPixels >= 6 && ratio >= 0.0002 && ratio <= 0.055) {
            out.vegSymbolGuess = 'Green vegetarian symbol detected on label';
          }
        }
      } catch {
        // ignore canvas CORS/taint errors
      }
      resolve(out);
    };
    img.onerror = () => resolve({});
    img.src = imageUrl;
  });
}

/** Tesseract word boxes as fractions of the image. */
async function toWords(data: any, url: string): Promise<OcrWord[]> {
  const size = await new Promise<{ w: number; h: number }>((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.naturalWidth || 1, h: img.naturalHeight || 1 });
    img.onerror = () => resolve({ w: 1, h: 1 });
    img.src = url;
  });
  const words: OcrWord[] = [];
  for (const block of data?.blocks || [])
    for (const para of block.paragraphs || [])
      for (const line of para.lines || [])
        for (const w of line.words || [])
          words.push({
            text: w.text,
            confidence: Math.max(0, Math.min(1, w.confidence / 100)),
            bbox: { x: w.bbox.x0 / size.w, y: w.bbox.y0 / size.h, w: (w.bbox.x1 - w.bbox.x0) / size.w, h: (w.bbox.y1 - w.bbox.y0) / size.h },
          });
  return words;
}

function classifyCategoryFromCorpus(corpus: string): CommodityIdentification {
  const lower = corpus.toLowerCase();
  let category = 'FOOD';
  if (/\b(shampoo|soap|toothpaste|face wash|lotion|sanitizer|body wash|hair oil)\b/.test(lower)) {
    category = 'PERSONAL_CARE';
  } else if (/\b(lipstick|cosmetic|makeup|foundation|mascara|perfume)\b/.test(lower)) {
    category = 'COSMETICS';
  } else if (/\b(detergent|cleaner|disinfectant|dishwash|floor cleaner|phenyl)\b/.test(lower)) {
    category = 'HOUSEHOLD';
  } else if (/\b(voltage|watt|240v|50hz|led bulb|appliance|charger|cable)\b/.test(lower)) {
    category = 'ELECTRICAL_CONSUMER_GOODS';
  } else if (/\b(proprietary food|breakfast cereal|oats|cereal|biscuit|chips|namkeen|noodle|spice|masala|flour|atta|rice|jaggery|nuts|seeds|chocolate|cocoa|snack|sweet|bakery|edible)\b/.test(lower)) {
    category = 'FOOD';
  } else if (/\b(fruit juice|beverage|carbonated|cola|soft drink|drinking water|mineral water|syrup|energy drink)\b/.test(lower)) {
    category = 'BEVERAGES';
  } else if (/\b(fssai|ingredients|nutritional|nutrition|kcal|protein|carbohydrate)\b/.test(lower)) {
    category = 'FOOD';
  } else {
    category = 'OTHER';
  }

  const lines = corpus
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 3);

  const nonMetaLines = lines.filter(
    (l) =>
      !/^(ingredients|nutritional|nutrition|allergen|manufactured|packed|marketed|m\.?r\.?p|net\s*(wt|qty|quantity)|batch|lot|fssai|lic\.?\s*no|consumer|customer|country\s*of\s*origin)/i.test(
        l
      )
  );

  const brand = nonMetaLines[0]?.slice(0, 60) || 'Observed Brand';
  const productName = nonMetaLines[1]?.slice(0, 80) || nonMetaLines[0]?.slice(0, 80) || 'Packaged Commodity';
  const genericMatch =
    corpus.match(/(?:generic\s*name|common\s*name|commodity|proprietary\s*food)\s*[:\-–]\s*([^\n)]+)/i)?.[1] ||
    productName;

  return {
    category,
    product_name: productName,
    brand,
    generic_name: genericMatch.trim(),
    package_type: 'pouch',
    confidence: 0.85,
    category_status: 'identified',
    notes: 'Classified offline via On-Device Tesseract WASM OCR',
  };
}

/**
 * 100% Offline On-Device OCR & Statutory Declaration Extractor.
 * Uses local `/ocr/worker.min.js`, `/ocr/tesseract-core*.wasm`, and `/ocr/eng.traineddata.gz`
 * bundled in `public/ocr/` — requires ZERO internet connectivity.
 */
export const offlineOcrService = {
  async analyzeLabelsOffline(
    inspectionId: string,
    images: InspectionImage[],
    onProgress?: OfflineOcrProgress,
    nodeAssetRoot?: string
  ): Promise<LabelExtractionResult> {
    if (!images || images.length === 0) {
      throw new Error('No inspection images available for offline OCR.');
    }

    onProgress?.('Starting 100% Offline On-Device OCR Engine (Tesseract WASM)...', 12);

    const workerOptions: any = nodeAssetRoot
      ? {
          langPath: nodeAssetRoot,
          gzip: true,
          cacheMethod: 'none',
        }
      : {
          workerPath: '/ocr/worker.min.js',
          corePath: '/ocr',
          langPath: '/ocr',
          gzip: true,
          workerBlobURL: false,
        };

    const worker = await createWorker('eng', 1, workerOptions);

    const rawOcr: Array<{
      image_id?: string;
      image_type: any;
      raw_text: string;
      detected_elements_count: number;
    }> = [];

    const pages: Array<{ image: InspectionImage; words: OcrWord[] }> = [];
    let detectedBarcode: string | undefined;
    let detectedQr: string | undefined;
    let detectedVegVisual: string | undefined;

    try {
      for (let i = 0; i < images.length; i++) {
        const img = images[i];
        const pct = 18 + Math.round(((i + 0.5) / images.length) * 62);
        onProgress?.(`Offline OCR scanning photo ${i + 1} of ${images.length} (${img.image_type})...`, pct);

        const [ocrRes, visualMarks] = await Promise.all([
          worker.recognize(img.image_url, {}, { text: true, blocks: true }),
          inspectVisualMarksInBrowser(img.image_url),
        ]);

        const words = await toWords(ocrRes?.data, img.image_url);
        pages.push({ image: img, words });
        // Captions and inkjet stamps are often read as separate blocks; the paired rows join them again.
        const text = [String(ocrRes?.data?.text || '').trim(), pairRows(words)].filter(Boolean).join('\n');
        const wordsCount = text ? text.split(/\s+/).length : 0;

        rawOcr.push({
          image_id: img.id,
          image_type: img.image_type || 'other',
          raw_text: text,
          detected_elements_count: wordsCount,
        });

        if (visualMarks.barcodeValue && !detectedBarcode) detectedBarcode = visualMarks.barcodeValue;
        if (visualMarks.qrValue && !detectedQr) detectedQr = visualMarks.qrValue;
        if (visualMarks.vegSymbolGuess && !detectedVegVisual) detectedVegVisual = visualMarks.vegSymbolGuess;
      }
    } finally {
      await worker.terminate().catch(() => {});
    }

    onProgress?.('Parsing statutory Legal Metrology & FSSAI declarations offline...', 88);

    const rawCorpus = rawOcr.map((r) => r.raw_text).filter(Boolean).join('\n');
    const corpus = rawCorpus
      .replace(/\b[Il|]\s*(kg|g|gm|gms|ml|l|ltr|litre)\b/gi, '1 $1')
      .replace(/\bR['5sS]\.?\s*(\d{1,6})\s*[.,]\s*[oO0]{2}\b/g, 'Rs. $1.00')
      .replace(/\b([0-3])\s+(\d)\s*[\/.,'\-|]+\s*([01]?\d)\s*[\/.,'\-|]+\s*(20[2-3]\d)\b/g, '$1$2/$3/$4')
      .replace(/\b([89])\s+(\d{6})\s+(\d{6})\b/g, '$1$2$3')
      .replace(/\b(890\d{4})[\s\r\n]+(\d{6})\b/g, '$1$2');
    const commodity = classifyCategoryFromCorpus(corpus);

    const extracted = new Map<string, { value: string; evidence: string }>();
    const put = (key: string, val?: string | null, ev?: string | null) => {
      const clean = (val || '').trim();
      if (!clean) return;
      extracted.set(key, {
        value: clean,
        evidence: (ev || clean).trim(),
      });
    };

    // Product Identity
    put('product_name', commodity.product_name);
    put('brand', commodity.brand);
    put('generic_name', commodity.generic_name);

    // Net Quantity
    const qtyMatch =
      corpus.match(
        /net\s*(?:wt\.?|weight|qty\.?|quantity|content|contents|vol\.?|volume)[\s\r\n:.\-]{0,20}([0-9]+(?:\.[0-9]+)?)\s*(kg|g|gm|gms|mg|ml|l|ltr|litre|litres|n|u|pcs|pieces|units|pack|packs|tablets|capsules)\b/i
      ) ||
      corpus.match(/\b([0-9]+(?:\.[0-9]+)?)\s*(kg|g|mg|ml|l)\b/i);
    if (qtyMatch) {
      put('net_quantity', `${qtyMatch[1]} ${qtyMatch[2]}`, qtyMatch[0]);
      put('net_quantity_value', qtyMatch[1], qtyMatch[0]);
      put('net_quantity_unit', qtyMatch[2], qtyMatch[0]);
    }

    // MRP, Currency & Tax Inclusion
    const hasTaxClause = /(?:incl\.?|inclusive)\s*(?:of\s*)?all\s*taxes|all\s*taxes\s*incl/i.test(corpus);
    const mrpMatch = corpus.match(
      /(?:m\.?r\.?p\.?|max(?:imum)?\.?\s*retail\s*price)[\s\S]{0,65}?(₹|rs\.?|inr)?\s*([0-9]+(?:\.[0-9]{1,2})?)/i
    );
    if (mrpMatch?.[2]) {
      const currency = mrpMatch[1] || (/\₹/.test(corpus) ? '₹' : 'Rs.');
      put('mrp', mrpMatch[2], mrpMatch[0]);
      put('mrp_currency', currency, mrpMatch[0]);
      put(
        'price_text',
        hasTaxClause ? `MRP ${currency} ${mrpMatch[2]} (Inclusive of all taxes)` : mrpMatch[0].replace(/\s+/g, ' '),
        mrpMatch[0].replace(/\s+/g, ' ')
      );
    }

    // Unit Sale Price
    const uspMatch = corpus.match(
      /(?:unit\s*sale\s*price|u\.?s\.?p\.?)\s*[:\-]?\s*([^\n|]+)/i
    );
    if (uspMatch?.[1]) put('unit_sale_price', uspMatch[1], uspMatch[0]);

    // Manufacturer / Packer / Address
    const mfrMatch = corpus.match(
      /(?:manufactured(?:\s*&\s*packed)?|mfd\.?)\s*by\s*[:\-]?\s*([^\n]+(?:\n(?!(?:country|consumer|customer|fssai|lic|m\.?r\.?p|batch|net))[^\n]+)?)/i
    );
    if (mfrMatch?.[1]) {
      const fullMfr = mfrMatch[1].replace(/\s+/g, ' ').trim();
      put('manufacturer_name', fullMfr, mfrMatch[0]);
      put('manufacturer_address', fullMfr, mfrMatch[0]);
    }
    const pkrMatch = corpus.match(/(?:packed|pkd\.?|marketed)\s*by\s*[:\-]?\s*([^\n]+(?:\n[^\n]+)?)/i);
    if (pkrMatch?.[1]) {
      const fullPkr = pkrMatch[1].replace(/\s+/g, ' ').trim();
      put('packer_name', fullPkr, pkrMatch[0]);
      put('packer_address', fullPkr, pkrMatch[0]);
    }

    // Country of Origin: only an explicit declaration counts
    const originMatch = corpus.match(/(?:country\s*of\s*origin|made\s*in|product\s*of)\s*[:\-]?\s*([A-Za-z ]{3,25})/i);
    if (originMatch?.[1]) {
      put('country_of_origin', originMatch[1], originMatch[0]);
    }

    const impMatch = corpus.match(/(?:imported\s*by|importer)\s*[:\-]?\s*([^\n]{8,160})/i);
    if (impMatch?.[1]) {
      put('importer_name', impMatch[1].split(',')[0], impMatch[0]);
      put('importer_address', impMatch[1], impMatch[0]);
    }

    // Consumer Care
    const emails = corpus.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
    const phones =
      corpus.match(/\b(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b|\b1800[\s-]?\d{3}[\s-]?\d{3,5}\b|\b0\d{2,4}[\s-]?\d{6,8}\b/g) ||
      [];
    const careCombined = Array.from(new Set([...phones, ...emails])).join(', ');
    if (careCombined) {
      put('consumer_care_contact', careCombined, careCombined);
    }

    // Dates & Batch
    const mfgDateMatch = corpus.match(
      /(?:mfd\.?|mfg\.?|manufactured(?:\s*on)?|pkd\.?|packed(?:\s*on)?)\s*[:\-.,]?\s*((?:[0-3]?\d[\/.\-\s])?(?:0?[1-9]|1[0-2]|jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[\/.\-\s,']*(?:20[2-3]\d|[2-3]\d))/i
    );
    if (mfgDateMatch?.[1]) put('manufacturing_date', mfgDateMatch[1], mfgDateMatch[0]);

    const expDateMatch = corpus.match(
      /(?:use\s*by|exp(?:iry)?(?:\s*date)?|best\s*before)\s*[:\-.,]?\s*((?:[0-3]?\d[\/.\-\s])?(?:0?[1-9]|1[0-2]|jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[\/.\-\s,']*(?:20[2-3]\d|[2-3]\d)|\d+\s*(?:months?|days?|years?)\s*from\s*[a-z ]+)/i
    );
    if (expDateMatch?.[1]) {
      put('expiry_date', expDateMatch[1], expDateMatch[0]);
      put('use_by_date', expDateMatch[1], expDateMatch[0]);
    }

    const batchMatch = corpus.match(
      /\b(?:batch\s*(?:no\.?|number|#)?|lot\s*(?:no\.?|number|#)?)\s*[:.\-]+\s*([A-Z0-9][A-Z0-9\/._-]{2,22})\b/i
    );
    if (batchMatch?.[1]) put('batch_number', batchMatch[1], batchMatch[0]);

    // FSSAI 14-digit license & logo
    const fssaiNear = corpus.match(
      /(?:fssai|lic(?:ense|ence)?\.?\s*no\.?|reg(?:istration)?\.?\s*no\.?)[^0-9]{0,30}((?:\d[\s-]?){13}\d)\b/i
    );
    const fssai14 = fssaiNear?.[1] || corpus.match(/\b([12]\d{13})\b/)?.[1];
    if (fssai14 && fssai14.replace(/\D/g, '').length === 14) {
      put('fssai_license_number', fssai14, fssaiNear?.[0] || fssai14);
    }
    if (/\bfssai\b/i.test(corpus)) {
      put('fssai_logo', 'FSSAI emblem / wordmark observed', 'fssai');
    }

    // Ingredients, Nutrition, Allergens, Veg Symbol
    const ingMatch = corpus.match(
      /ingredients?\s*[:\-]\s*([^\n]{5,}(?:\n(?!(?:nutritional|nutrition|allergen|storage|manufactured|marketed|packed|m\.?r\.?p|net\s*(?:wt|qty)|fssai|customer|consumer))[^\n]+)*)/i
    );
    if (ingMatch?.[1]) put('ingredients_list', ingMatch[1].replace(/\s+/g, ' '), ingMatch[0]);

    const nutMatch = corpus.match(
      /(?:nutritional\s*information|nutrition\s*facts)[\s\S]{15,750}?(?=\n\s*(?:ingredients|allergen|manufactured|marketed|packed|storage|customer|consumer|fssai|$))/i
    );
    if (nutMatch?.[0]) put('nutritional_information', nutMatch[0].replace(/\s+/g, ' '), nutMatch[0]);

    const algMatch = corpus.match(
      /(?:allergen\s*(?:information|advice|warning|declaration)?\s*[:\-]\s*[^\n]+|(?:contains|may\s*contain)\s*[:\-]?\s*(?!added\s*flavou?rs?\b)[^\n]*(?:wheat|gluten|milk|dairy|whey|soy|soya|peanut|groundnut|nut|almond|cashew|walnut|pistachio|egg|fish|crustacean|oat|barley|sulphite|sulfite)[^\n]*)/i
    );
    if (algMatch?.[0]) put('allergen_declaration', algMatch[0], algMatch[0]);

    if (detectedVegVisual) {
      put('veg_nonveg_symbol', detectedVegVisual, detectedVegVisual);
    } else if (/\b(vegetarian|100%\s*veg|green\s*dot)\b/i.test(corpus)) {
      put('veg_nonveg_symbol', 'Vegetarian declaration observed');
    } else if (/\b(non[\s-]*veg|contains\s*egg)\b/i.test(corpus)) {
      put('veg_nonveg_symbol', 'Non-Vegetarian declaration observed');
    }

    // Barcode & QR
    const eanMatch = detectedBarcode || corpus.match(/\b(890\d{10}|\d{13}|\d{12})\b/)?.[1];
    if (eanMatch && eanMatch.length !== 14) {
      put('barcode', eanMatch, eanMatch);
    }
    if (detectedQr) {
      put('qr_code', detectedQr, detectedQr);
    }

    const fields: ExtractedDeclarationField[] = Object.entries(CANONICAL_META).map(([key, meta]) => {
      const hit = extracted.get(key);
      if (hit) {
        let source = pages[0].image;
        let found: ReturnType<typeof locatePassage> = null;
        for (const page of pages) {
          for (const probe of [hit.evidence, hit.value]) {
            const at = locatePassage(page.words, probe);
            if (at && (!found || at.confidence > found.confidence)) {
              found = at;
              source = page.image;
            }
          }
        }
        // There is no enhancement or second pass on the device, so nothing here is certain enough to accuse a trader.
        const tier = source.capture?.quality_tier === 'PASS' ? ('PASS' as const) : ('ENHANCE' as const);
        const confidence = Math.min(found?.confidence ?? 0.5, tier === 'PASS' ? 0.85 : ENHANCE_CONFIDENCE_CAP);
        return {
          field_key: key,
          field_name: meta.name,
          category: meta.category as any,
          value: hit.value,
          status: confidence >= 0.7 ? ('clearly_detected' as const) : confidence >= 0.4 ? ('partially_detected' as const) : ('unclear' as const),
          confidence: Math.round(confidence * 100) / 100,
          evidence_text: hit.evidence,
          raw_text: hit.evidence,
          normalized_value: normalizeFieldValue(key, hit.value),
          bbox: found?.bbox ?? null,
          bbox_original: found?.bbox ?? null,
          quality_tier: tier,
          source_image_id: source.id,
          source_image_type: source.image_type,
        };
      }
      return {
        field_key: key,
        field_name: meta.name,
        category: meta.category as any,
        value: null,
        status: 'not_observed' as const,
        confidence: 0,
        evidence_text: null,
        source_image_type: 'other',
      };
    });

    onProgress?.('Offline On-Device OCR completed.', 100);

    return {
      id: 'ext-offline-' + Date.now(),
      inspection_id: inspectionId,
      commodity_identification: commodity,
      analyzed_at: new Date().toISOString(),
      model_used: 'tesseract-wasm-offline',
      images_analyzed_count: images.length,
      overall_readability: images.every((i) => i.capture?.quality_tier === 'PASS') ? 'high' : 'medium',
      conflict_detected: false,
      conflicts_summary: [],
      notes: `Analyzed ${images.length} photo(s) 100% offline using local On-Device Tesseract WASM OCR.`,
      raw_ocr: rawOcr,
      fields,
      status: 'completed',
    };
  },
};
