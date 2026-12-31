import type { ComplianceEvaluationResult, ExtractedDeclarationField, ImageProcessingRecord, InspectionImage, NormalizedBox } from '../types';
import { padBox } from './evidence';

const loaded = new Map<string, Promise<HTMLImageElement>>();

function loadImage(url: string): Promise<HTMLImageElement> {
  let p = loaded.get(url);
  if (!p) {
    p = new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Image could not be loaded'));
      img.src = url;
    });
    p.catch(() => loaded.delete(url));
    if (loaded.size > 24) loaded.delete(loaded.keys().next().value!);
    loaded.set(url, p);
  }
  return p;
}

export interface Crop {
  dataUrl: string;
  width: number;
  height: number;
}

/** Cuts the evidence region (plus margin) out of an image. With no box, returns the whole image scaled down. */
export async function cropEvidence(url: string, box: NormalizedBox | null | undefined, maxWidth = 900): Promise<Crop> {
  const img = await loadImage(url);
  const b = box ? padBox(box, 0.15) : { x: 0, y: 0, w: 1, h: 1 };
  const sw = Math.max(1, b.w * img.naturalWidth);
  const sh = Math.max(1, b.h * img.naturalHeight);
  const scale = Math.min(1, maxWidth / sw, maxWidth / sh);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(sw * scale));
  canvas.height = Math.max(1, Math.round(sh * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, b.x * img.naturalWidth, b.y * img.naturalHeight, sw, sh, 0, 0, canvas.width, canvas.height);
  return { dataUrl: canvas.toDataURL('image/jpeg', 0.88), width: canvas.width, height: canvas.height };
}

/** Where to look for a field or finding, in the original photo and in the enhanced copy (if one was made). */
export function evidenceSources(
  e: Pick<ExtractedDeclarationField, 'source_image_id' | 'bbox' | 'bbox_original'> | Pick<ComplianceEvaluationResult, 'source_image_id' | 'evidence_bbox' | 'evidence_bbox_original'>,
  images: InspectionImage[],
  processing: ImageProcessingRecord[] = []
) {
  const image = images.find((i) => i.id === e.source_image_id);
  const enhanced = processing.find((p) => p.image_id === e.source_image_id)?.enhanced_url;
  const bbox = 'evidence_bbox' in e ? e.evidence_bbox : (e as ExtractedDeclarationField).bbox;
  const bboxOriginal = 'evidence_bbox_original' in e ? e.evidence_bbox_original : (e as ExtractedDeclarationField).bbox_original;
  return {
    original: image ? { url: image.image_url, box: bboxOriginal ?? null } : null,
    enhanced: image && enhanced ? { url: enhanced, box: bbox ?? null } : null,
  };
}
