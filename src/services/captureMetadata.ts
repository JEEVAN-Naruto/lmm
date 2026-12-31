import type { CaptureMetadata, GpsFix } from '../types';
import { toIst } from './canonical';
import { measureQuality, QUALITY_LONG_EDGE, triageQuality, type GrayImage } from './imageQuality';

/** SHA-256 of the exact bytes. Null where the browser offers no secure crypto (plain http on a LAN). */
export async function sha256Hex(blob: Blob): Promise<string | null> {
  if (!globalThis.crypto?.subtle) return null;
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

let lastFix: Promise<{ gps: GpsFix | null; gps_error?: string }> | null = null;
let lastFixAt = 0;

/** One location request serves every shot taken within the same minute. */
export function getGps(): Promise<{ gps: GpsFix | null; gps_error?: string }> {
  if (lastFix && Date.now() - lastFixAt < 60_000) return lastFix;
  lastFixAt = Date.now();
  lastFix = new Promise((resolve) => {
    if (!navigator.geolocation) return resolve({ gps: null, gps_error: 'Location not supported on this device' });
    const timer = setTimeout(() => resolve({ gps: null, gps_error: 'No location fix in time' }), 6000);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        clearTimeout(timer);
        resolve({ gps: { latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy_m: Math.round(p.coords.accuracy) } });
      },
      (e) => {
        clearTimeout(timer);
        lastFix = null; // try again on the next shot
        resolve({ gps: null, gps_error: e.code === e.PERMISSION_DENIED ? 'Location permission denied' : 'Location unavailable' });
      },
      { enableHighAccuracy: true, timeout: 5500, maximumAge: 60_000 }
    );
  });
  return lastFix;
}

export function toGray(source: CanvasImageSource, width: number, height: number): GrayImage {
  const scale = Math.min(1, QUALITY_LONG_EDGE / Math.max(width, height));
  const w = Math.max(3, Math.round(width * scale));
  const h = Math.max(3, Math.round(height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(source, 0, 0, w, h);
  const rgba = ctx.getImageData(0, 0, w, h).data;
  const data = new Uint8Array(w * h);
  for (let i = 0; i < data.length; i++) {
    data[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
  }
  return { data, width: w, height: h };
}

/** Everything about a photo that must be fixed before it is stored or sent anywhere. */
export async function describeCapture(
  blob: Blob,
  extra: Pick<CaptureMetadata, 'burst_id' | 'burst_frames'> & { source: 'camera' | 'file' }
): Promise<CaptureMetadata> {
  const now = new Date();
  const [original_sha256, location, quality] = await Promise.all([
    sha256Hex(blob),
    getGps(),
    createImageBitmap(blob)
      .then((bmp) => {
        const { glare_grid: _grid, ...metrics } = measureQuality(toGray(bmp, bmp.width, bmp.height));
        bmp.close();
        return { quality_metrics: metrics, ...triageQuality(metrics) };
      })
      .catch(() => null),
  ]);
  return {
    original_sha256,
    captured_at_utc: now.toISOString(),
    captured_at_ist: toIst(now),
    source: extra.source,
    // For a file, GPS and time describe the import. The file's own timestamp is kept beside them.
    file_modified_at: extra.source === 'file' && blob instanceof File ? new Date(blob.lastModified).toISOString() : undefined,
    ...location,
    burst_id: extra.burst_id,
    burst_frames: extra.burst_frames,
    quality_tier: quality?.tier,
    quality_metrics: quality?.quality_metrics,
    quality_reasons: quality?.reasons,
  };
}
