import { InspectionImage, LabelExtractionResult } from '../types';
import { offlineOcrService } from './offlineOcrService';

export interface AnalysisProgressCallback {
  (stage: string, percent: number): void;
}

export interface VisionHealthStatus {
  status: string;
  offline_mode?: boolean;
  local_ocr_ready?: boolean;
  groq_configured: boolean;
  gemini_configured?: boolean;
  provider: string;
  model: string;
  providers_configured?: Array<{ provider: string; model: string }>;
  local_db?: {
    engine: string;
    db_path: string;
    uploads_dir: string;
    db_size_bytes: number;
    counts: Record<string, number>;
  };
  timestamp: string;
}

const FORCE_OFFLINE_OCR_STORAGE = 'lm_force_offline_ocr';
const LOCAL_VISION_URL_STORAGE = 'lm_local_vision_url';
const LOCAL_VISION_MODEL_STORAGE = 'lm_local_vision_model';

/**
 * Preserves high resolution (up to 2048px) for fine-print OCR while keeping each
 * image compact enough (~600–950 KB max) for fast multi-image Vision API calls.
 */
async function compressImageForVision(imageUrl: string, maxDim = 2048, quality = 0.88): Promise<string> {
  if (!imageUrl || !imageUrl.startsWith('data:image/')) return imageUrl;
  // Keep crisp small/medium images untouched (< 900 KB base64)
  if (imageUrl.length < 1_200_000) return imageUrl;

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const scale = maxDim / Math.max(width, height);
          width = Math.round(width * scale);
          height = Math.round(height * scale);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(imageUrl);
          return;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, width, height);
        let compressed = canvas.toDataURL('image/jpeg', quality);
        // If still > 1.25 MB base64, step quality down slightly to stay under Groq's 4MB batch cap
        if (compressed.length > 1_650_000) {
          compressed = canvas.toDataURL('image/jpeg', 0.78);
        }
        resolve(compressed.length < imageUrl.length ? compressed : imageUrl);
      } catch {
        resolve(imageUrl);
      }
    };
    img.onerror = () => resolve(imageUrl);
    img.src = imageUrl;
  });
}

// Keys belong on the server. Earlier versions kept one in the browser, so remove any that is left.
if (typeof localStorage !== 'undefined') {
  localStorage.removeItem('lm_groq_api_key');
  localStorage.removeItem('lm_gemini_api_key');
}

export const aiService = {
  /** Provenance of an extraction for the audit trail: which bytes were read, by what, and how they were altered. */
  auditSummary(result: LabelExtractionResult): Record<string, unknown> {
    return {
      model: result.model_used,
      images: (result.image_processing || []).map((p) => ({
        image_id: p.image_id,
        input_sha256: p.input_sha256,
        enhanced_sha256: p.enhanced_sha256 ?? null,
        enhancement_version: p.enhancement_version ?? null,
        transforms_applied: p.transforms_applied,
        quality_tier: p.quality_tier,
      })),
      fields: result.fields
        .filter((f) => f.status !== 'not_observed')
        .map((f) => ({ field: f.field_key, value: f.value, confidence: f.confidence })),
    };
  },

  isOfflineModePreferred(): boolean {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
    const saved = localStorage.getItem(FORCE_OFFLINE_OCR_STORAGE);
    if (saved !== null) return saved === 'true';
    return import.meta.env.VITE_OFFLINE_MODE !== 'false';
  },

  setOfflineModePreferred(enabled: boolean): void {
    localStorage.setItem(FORCE_OFFLINE_OCR_STORAGE, enabled ? 'true' : 'false');
  },

  getLocalVisionConfig(): { url: string; model: string } {
    return {
      url: (localStorage.getItem(LOCAL_VISION_URL_STORAGE) || '').trim(),
      model: (localStorage.getItem(LOCAL_VISION_MODEL_STORAGE) || '').trim(),
    };
  },

  setLocalVisionConfig(url: string, model: string): void {
    if (url.trim()) localStorage.setItem(LOCAL_VISION_URL_STORAGE, url.trim());
    else localStorage.removeItem(LOCAL_VISION_URL_STORAGE);
    if (model.trim()) localStorage.setItem(LOCAL_VISION_MODEL_STORAGE, model.trim());
    else localStorage.removeItem(LOCAL_VISION_MODEL_STORAGE);
  },

  async runOfflineAnalysis(
    inspectionId: string,
    images: InspectionImage[],
    onProgress?: AnalysisProgressCallback,
    browserWasmOnly = false
  ): Promise<LabelExtractionResult> {
    if (!browserWasmOnly) {
      try {
        onProgress?.('Running 100% Offline Local Native OCR Engine...', 25);
        const compressedImages = await Promise.all(
          images.map(async (img) => ({
            id: img.id,
            image_type: img.image_type,
            image_url: await compressImageForVision(img.image_url),
            file_name: img.file_name,
            physically_illegible: img.capture?.physically_illegible,
          }))
        );
        const resp = await fetch('/api/ai/analyze-labels', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-force-offline-ocr': 'true',
          },
          body: JSON.stringify({
            inspection_id: inspectionId,
            images: compressedImages,
          }),
        });
        if (resp.ok) {
          const data = await resp.json();
          onProgress?.('Offline Native OCR completed.', 100);
          return data as LabelExtractionResult;
        }
      } catch {
        // Local Node server is stopped; proceed directly to in-browser Tesseract WASM OCR
      }
    }
    return offlineOcrService.analyzeLabelsOffline(inspectionId, images, onProgress);
  },

  /**
   * Fetches live Vision API health and server key/model fallback chain from /api/health.
   */
  async checkHealth(): Promise<VisionHealthStatus> {
    const response = await fetch('/api/health', {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      throw new Error(`Health check failed with HTTP status ${response.status}`);
    }
    const data = await response.json();
    return {
      status: data.status || 'ok',
      offline_mode: Boolean(data.offline_mode),
      local_ocr_ready: Boolean(data.local_ocr_ready),
      groq_configured: Boolean(data.groq_configured ?? data.gemini_configured),
      gemini_configured: Boolean(data.gemini_configured ?? data.groq_configured),
      provider: data.provider || 'local_ocr',
      model: data.model || 'windows-native-winrt-ocr (Offline)',
      providers_configured: Array.isArray(data.providers_configured) ? data.providers_configured : [],
      local_db: data.local_db,
      timestamp: data.timestamp || new Date().toISOString(),
    };
  },

  /**
   * Sends inspection label images to the secure server-side multi-provider Vision OCR pipeline
   * (Groq → OpenRouter → Google Gemini automatic fallback).
   * Automatically clears any rejected browser override key from localStorage.
   */
  async analyzeInspectionLabels(
    inspectionId: string,
    images: InspectionImage[],
    onProgress?: AnalysisProgressCallback
  ): Promise<LabelExtractionResult> {
    if (!images || images.length === 0) {
      throw new Error('No inspection images available: Capture or upload at least one product-label image before starting analysis.');
    }

    onProgress?.('Preparing and validating label image pixels for visual OCR...', 15);

    // If the browser itself is completely disconnected from localhost (e.g. PWA cached shell with server stopped),
    // run 100% in-browser WASM OCR directly. Otherwise, call localhost /api/ai/analyze-labels (which runs
    // local Native WinRT OCR / local Ollama Vision LLM offline on localhost, with WASM fallback).
    if (typeof navigator !== 'undefined' && navigator.onLine === false && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
      return this.runOfflineAnalysis(inspectionId, images, onProgress);
    }

    if (localStorage.getItem(FORCE_OFFLINE_OCR_STORAGE) === 'wasm') {
      return this.runOfflineAnalysis(inspectionId, images, onProgress);
    }

    onProgress?.('Invoking Localhost Vision / Offline OCR pipeline on packaging faces...', 40);

    const localVision = this.getLocalVisionConfig();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (localVision.url) {
      headers['x-local-vision-url'] = localVision.url;
    }
    if (localVision.model) {
      headers['x-local-vision-model'] = localVision.model;
    }

    const compressedImages = await Promise.all(
      images.map(async (img) => ({
        id: img.id,
        image_type: img.image_type,
        image_url: await compressImageForVision(img.image_url),
        file_name: img.file_name,
        physically_illegible: img.capture?.physically_illegible,
      }))
    );

    const payload = {
      inspection_id: inspectionId,
      images: compressedImages,
    };

    let response: Response;
    try {
      response = await fetch('/api/ai/analyze-labels', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
    } catch (networkErr) {
      console.warn('Localhost API unreachable — falling back to 100% Offline On-Device Browser WASM OCR:', networkErr);
      onProgress?.('Server offline — switching to On-Device Browser WASM OCR Engine...', 45);
      return this.runOfflineAnalysis(inspectionId, images, onProgress, true);
    }

    const body = await response.json().catch(() => ({}));

    if (!response.ok) {
      // Automatically fall back to On-Device Offline OCR when cloud keys are missing or quota-exhausted!
      if (response.status === 429 || response.status === 502 || response.status === 503 || response.status === 504) {
        console.warn('Vision API unavailable/quota reached — falling back to Offline On-Device Browser WASM OCR:', body);
        onProgress?.('Running 100% Offline On-Device Browser WASM OCR...', 50);
        return this.runOfflineAnalysis(inspectionId, images, onProgress, true);
      }
      const msg = body.message || body.error || `Label analysis failed with HTTP status ${response.status}`;
      throw new Error(msg);
    }

    onProgress?.('Structuring statutory declarations & computing confidence scores...', 85);
    onProgress?.('Analysis completed.', 100);

    return body as LabelExtractionResult;
  },
};
