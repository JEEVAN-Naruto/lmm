import React, { useState, useRef, useEffect, useCallback } from 'react';
import { RefreshCw, X, AlertCircle, Upload, CheckCircle2 } from 'lucide-react';
import { ImageType } from '../../types';
import { toGray } from '../../services/captureMetadata';
import { measureQuality, selectBurstFrames, triageQuality } from '../../services/imageQuality';

export interface BurstInfo {
  burst_id: string;
  burst_frames: number;
}

const BURST_FRAMES = 5;
const BURST_GAP_MS = 80;

interface CameraCaptureViewProps {
  imageType: ImageType;
  onPhotoCaptured: (blob: Blob, fileName: string, capturedType: ImageType, burst: BurstInfo) => void;
  onCancel: () => void;
  onFallbackUpload: () => void;
}

// The four legally relevant surfaces come first; the rest are optional extras.
const FACE_ORDER: ImageType[] = ['front', 'back', 'mrp_seam', 'tamper', 'barcode', 'side', 'top', 'bottom', 'qr', 'other'];

const SLOT_HINTS: Partial<Record<ImageType, string>> = {
  front: 'Name, net quantity and veg / non-veg mark',
  back: 'Address, ingredients, nutrition, licence and consumer care',
  mrp_seam: 'Fill the frame with the MRP, batch and date stamp',
  tamper: 'Any sticker, scratch or tear, as close as you can',
  barcode: 'Optional: barcode bars and digits',
};

export const CameraCaptureView: React.FC<CameraCaptureViewProps> = ({
  imageType,
  onPhotoCaptured,
  onCancel,
  onFallbackUpload,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [activeType, setActiveType] = useState<ImageType>(imageType);
  const [isInitializing, setIsInitializing] = useState(true);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [capturedCount, setCapturedCount] = useState(0);
  const [thumbnails, setThumbnails] = useState<Array<{ url: string; type: ImageType }>>([]);
  const captureLockRef = useRef(false);
  const [isBursting, setIsBursting] = useState(false);
  const [lastShot, setLastShot] = useState<string | null>(null);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  }, []);

  const startCamera = useCallback(async () => {
    setIsInitializing(true);
    setCameraError(null);
    stopStream();

    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Camera access is not supported by this browser environment.');
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: 2560 },
          height: { ideal: 1440 },
        },
        audio: false,
      });

      streamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
    } catch (err: any) {
      console.warn('Camera initiation failed:', err);
      let message = 'Unable to access camera device.';
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        message = 'Camera permission was denied. Please allow camera permissions or upload images.';
      } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
        message = 'No camera found on this device.';
      } else if (err.message) {
        message = err.message;
      }
      setCameraError(message);
    } finally {
      setIsInitializing(false);
    }
  }, [facingMode, stopStream]);

  useEffect(() => {
    startCamera();
    return () => {
      stopStream();
    };
  }, [startCamera, stopStream]);

  const thumbnailsRef = useRef(thumbnails);
  thumbnailsRef.current = thumbnails;
  useEffect(() => () => thumbnailsRef.current.forEach((t) => URL.revokeObjectURL(t.url)), []);

  const grabFrame = (video: HTMLVideoElement): HTMLCanvasElement => {
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1920;
    canvas.height = video.videoHeight || 1080;
    canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas;
  };

  /** Takes a rapid burst, keeps the sharpest frame, and a second one only if it shows what glare hid in the first. */
  const handleCapture = async () => {
    const video = videoRef.current;
    if (captureLockRef.current || !video) return;
    captureLockRef.current = true;
    setIsBursting(true);
    const shotType = activeType;
    try {
      const frames: HTMLCanvasElement[] = [];
      for (let i = 0; i < BURST_FRAMES; i++) {
        if (i > 0) await new Promise((r) => setTimeout(r, BURST_GAP_MS));
        frames.push(grabFrame(video));
      }
      const measured = frames.map((c) => measureQuality(toGray(c, c.width, c.height)));
      const keep = selectBurstFrames(measured);
      const burst: BurstInfo = { burst_id: `burst-${Date.now()}`, burst_frames: frames.length };

      for (const index of keep) {
        const blob = await new Promise<Blob | null>((r) => frames[index].toBlob(r, 'image/jpeg', 0.95));
        if (!blob) continue;
        setThumbnails((prev) => [...prev, { url: URL.createObjectURL(blob), type: shotType }]);
        setCapturedCount((n) => n + 1);
        onPhotoCaptured(blob, `capture_${shotType}_${Date.now()}_${index + 1}.jpg`, shotType, burst);
      }

      const { tier, reasons } = triageQuality(measured[keep[0]]);
      if (tier === 'HARD_REJECT') {
        setLastShot(`Retake this one: ${reasons.join(', ')}`);
        return; // stay on the same surface
      }
      setLastShot(
        keep.length > 1
          ? `Kept 2 of ${frames.length} frames: glare moved between them`
          : `Kept the sharpest of ${frames.length} frames${tier === 'ENHANCE' ? ` (${reasons.join(', ').toLowerCase()})` : ''}`
      );
      setActiveType(FACE_ORDER[FACE_ORDER.indexOf(shotType) + 1] ?? 'other');
    } finally {
      captureLockRef.current = false;
      setIsBursting(false);
    }
  };

  const toggleFacingMode = () => {
    setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'));
  };

  const typeLabels: Record<ImageType, string> = {
    front: 'Front (PDP)',
    back: 'Back Declarations',
    mrp_seam: 'MRP / Batch / Date',
    tamper: 'Tamper / Sticker',
    side: 'Side Panel',
    top: 'Top / Cap',
    bottom: 'Bottom',
    barcode: 'Barcode',
    qr: 'QR / Care',
    other: 'Other Detail',
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/95 flex flex-col items-center justify-between text-white p-4">
      {/* Top Controls Bar */}
      <div className="w-full max-w-2xl flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/10">
        <div className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-[#B8F22D] animate-pulse" />
          <span className="text-xs font-mono uppercase tracking-wider text-slate-300">
            Face: <strong className="text-white font-bold">{typeLabels[activeType] || activeType}</strong>
            <span className="text-slate-400 ml-2">(Unlimited Shots)</span>
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            stopStream();
            onCancel();
          }}
          className="p-2 rounded-full hover:bg-white/10 text-slate-300 hover:text-white transition-colors"
          title="Close Camera"
        >
          <X className="w-6 h-6" />
        </button>
      </div>

      {/* Quick Face Selector Strip */}
      <div className="w-full max-w-2xl flex items-center gap-1.5 overflow-x-auto py-2">
        {FACE_ORDER.map((face) => (
          <button
            key={face}
            type="button"
            onClick={() => setActiveType(face)}
            className={`px-2.5 py-1 rounded text-[11px] font-mono uppercase whitespace-nowrap border transition-colors ${
              activeType === face
                ? 'bg-[#B8F22D] text-[#111111] border-[#B8F22D] font-bold'
                : 'bg-white/10 text-slate-300 border-white/15 hover:bg-white/20'
            }`}
          >
            {typeLabels[face]}
          </button>
        ))}
      </div>

      {/* Viewfinder Area */}
      <div className="relative w-full max-w-2xl flex-1 my-2 rounded-lg overflow-hidden bg-slate-900 border border-white/20 flex items-center justify-center">
        {isInitializing && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-900 z-10 text-slate-300">
            <div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" />
            <span className="text-xs font-mono">Initializing camera viewfinder...</span>
          </div>
        )}

        {cameraError ? (
          <div className="p-6 max-w-md text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-red-900/40 border border-red-500/50 flex items-center justify-center mx-auto text-red-400">
              <AlertCircle className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-bold text-sm text-white">Camera Viewfinder Unavailable</h3>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">{cameraError}</p>
            </div>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => startCamera()}
                className="w-full sm:w-auto px-4 py-2 bg-slate-800 hover:bg-slate-700 text-xs font-semibold rounded border border-slate-600 transition-colors"
              >
                Retry Camera
              </button>
              <button
                type="button"
                onClick={() => {
                  stopStream();
                  onFallbackUpload();
                }}
                className="w-full sm:w-auto px-4 py-2 bg-[#B8F22D] text-[#111111] text-xs font-bold rounded transition-colors inline-flex items-center justify-center gap-1.5"
              >
                <Upload className="w-3.5 h-3.5" />
                Select Images Instead
              </button>
            </div>
          </div>
        ) : (
          <>
            <video
              ref={videoRef}
              playsInline
              autoPlay
              muted
              className="w-full h-full object-cover"
            />

            <div className="absolute inset-6 pointer-events-none border-2 border-dashed border-white/50 rounded-lg flex flex-col justify-between p-3">
              <div className="flex justify-between text-[10px] font-mono text-white/90 bg-black/50 px-2 py-0.5 rounded self-start">
                {SLOT_HINTS[activeType] || 'Capture as many angles and close-ups as needed'}
              </div>
              <div className="flex justify-between items-end">
                <span className="text-[9px] font-mono text-white/75 bg-black/50 px-1.5 py-0.5 rounded">
                  {lastShot || 'Hold steady: each press takes a 5-frame burst'}
                </span>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Captured Photos Strip (unlimited multi-shot support) */}
      {capturedCount > 0 && (
        <div className="w-full max-w-2xl px-2 pb-1">
          <div className="flex items-center gap-2 overflow-x-auto py-1">
            {thumbnails.map((t, i) => (
              <div key={`${t.url}-${i}`} className="relative shrink-0">
                <img
                  src={t.url}
                  alt={`Capture ${i + 1}`}
                  className="w-14 h-14 object-cover rounded-md border border-white/30"
                />
                <span className="absolute bottom-0 inset-x-0 bg-black/75 text-[8px] font-mono text-center uppercase truncate px-0.5">
                  {t.type}
                </span>
              </div>
            ))}
            <span className="text-[11px] font-mono text-[#B8F22D] ml-1 whitespace-nowrap font-bold">
              {capturedCount} photo{capturedCount > 1 ? 's' : ''} captured
            </span>
          </div>
        </div>
      )}

      {/* Bottom Shutter & Tool Controls */}
      <div className="w-full max-w-2xl flex items-center justify-around py-3">
        <button
          type="button"
          onClick={toggleFacingMode}
          disabled={Boolean(cameraError) || isInitializing}
          className="flex flex-col items-center gap-1 text-slate-300 hover:text-white disabled:opacity-30 transition-colors p-2"
          title="Switch Camera (Front/Back)"
        >
          <div className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center border border-white/20">
            <RefreshCw className="w-5 h-5" />
          </div>
          <span className="text-[10px] font-medium">Flip Camera</span>
        </button>

        <button
          id="btn-capture-shutter"
          type="button"
          onClick={handleCapture}
          disabled={Boolean(cameraError) || isInitializing || isBursting}
          className="flex flex-col items-center gap-1 group disabled:opacity-30"
          title="Capture Label Photo"
        >
          <div className="w-18 h-18 rounded-full border-4 border-white bg-white/20 flex items-center justify-center group-active:scale-95 transition-transform shadow-lg shadow-black/50">
            <div className="w-14 h-14 rounded-full bg-white group-hover:bg-[#B8F22D]" />
          </div>
          <span className="text-xs font-bold text-white tracking-wide mt-1">
            {isBursting ? 'Hold steady...' : `Capture Photo (${capturedCount} saved)`}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            stopStream();
            onFallbackUpload();
          }}
          className="flex flex-col items-center gap-1 text-slate-300 hover:text-white transition-colors p-2"
          title="Select multiple files from gallery"
        >
          <div className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center border border-white/20">
            <Upload className="w-5 h-5" />
          </div>
          <span className="text-[10px] font-medium">Select Files</span>
        </button>

        <button
          type="button"
          onClick={() => {
            stopStream();
            onCancel();
          }}
          disabled={capturedCount === 0}
          className="flex flex-col items-center gap-1 text-[#B8F22D] hover:text-white disabled:opacity-30 transition-colors p-2"
          title="Finish and close camera"
        >
          <div className="w-10 h-10 rounded-full bg-[#B8F22D]/20 flex items-center justify-center border border-[#B8F22D]/50">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <span className="text-[10px] font-bold">Done ({capturedCount})</span>
        </button>
      </div>
    </div>
  );
};
