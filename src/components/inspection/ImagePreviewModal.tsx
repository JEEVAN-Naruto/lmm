import React from 'react';
import { CheckCircle2, AlertTriangle, RefreshCw, Check, X, ShieldAlert, Sparkles } from 'lucide-react';
import { ImageType } from '../../types';
import { ImageQualityResult } from './ImageQualityChecker';

interface ImagePreviewModalProps {
  imagePreviewUrl: string;
  imageType: ImageType;
  quality: ImageQualityResult | null;
  isSaving: boolean;
  onConfirm: () => void;
  onRetake: () => void;
}

export const ImagePreviewModal: React.FC<ImagePreviewModalProps> = ({
  imagePreviewUrl,
  imageType,
  quality,
  isSaving,
  onConfirm,
  onRetake,
}) => {
  const typeLabels: Record<ImageType, string> = {
    front: 'Front Panel (Principal Display Panel)',
    back: 'Back Panel (Statutory Declarations)',
    side: 'Side Panel (Nutritional / Additional Info)',
    top: 'Top Face (Cap / Seal / Batch Marking)',
    bottom: 'Bottom Face',
    mrp_seam: 'MRP / Batch / Date Stamp',
    tamper: 'Tamper / Over-Sticker Close-Up',
    barcode: 'Barcode / GTIN Code',
    qr: 'QR Code / Consumer Care Scan',
    other: 'Other Label Detail',
  };

  const formatFileSize = (bytes?: number) => {
    if (!bytes) return 'Unknown size';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
      <div className="bg-white rounded-lg border border-slate-200 shadow-xl w-full max-w-xl overflow-hidden flex flex-col my-auto animate-in fade-in zoom-in-95 duration-150">
        {/* Modal Header */}
        <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#004a99] block font-mono">
              Label Image Verification
            </span>
            <h2 className="text-sm font-bold text-slate-900">
              Preview: {typeLabels[imageType] || imageType}
            </h2>
          </div>
          <button
            type="button"
            onClick={onRetake}
            disabled={isSaving}
            className="text-slate-400 hover:text-slate-600 p-1.5 rounded"
            title="Cancel and Retake"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body: Image Preview */}
        <div className="p-4 bg-slate-950 flex items-center justify-center max-h-[380px] overflow-hidden relative">
          <img
            src={imagePreviewUrl}
            alt={`Captured label ${imageType}`}
            className="max-h-[360px] max-w-full object-contain rounded"
          />
        </div>

        {/* Quality Check & Metadata Section */}
        <div className="p-4 bg-white border-t border-slate-100 space-y-3 text-xs">
          <div className="grid grid-cols-3 gap-2 bg-slate-50 p-2.5 rounded border border-slate-200 text-slate-700">
            <div>
              <span className="text-[10px] text-slate-400 block uppercase font-semibold">Classification</span>
              <span className="font-bold text-slate-900 capitalize">{imageType}</span>
            </div>
            <div>
              <span className="text-[10px] text-slate-400 block uppercase font-semibold">Resolution</span>
              <span className="font-mono font-medium text-slate-900">
                {quality ? `${quality.width} × ${quality.height} px` : 'Analyzing...'}
              </span>
            </div>
            <div>
              <span className="text-[10px] text-slate-400 block uppercase font-semibold">File Size</span>
              <span className="font-mono font-medium text-slate-900">
                {formatFileSize(quality?.fileSize)}
              </span>
            </div>
          </div>

          {/* Quality Assessment Banner */}
          {quality?.warning ? (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded text-amber-900 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
              <div className="text-[11px] leading-relaxed">
                <strong className="font-semibold block text-amber-950">Image Quality Notice:</strong>
                {quality.warning}
                <p className="mt-1 text-amber-800 font-medium">
                  You may still proceed, but a higher-resolution close-up is recommended for optimal rule verification.
                </p>
              </div>
            </div>
          ) : (
            <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded text-emerald-900 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
              <span className="text-[11px] font-medium">
                Image Quality Passed: Resolution and clarity are adequate for Legal Metrology rule verification.
              </span>
            </div>
          )}
        </div>

        {/* Modal Actions Footer with Large Tactile Targets */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onRetake}
            disabled={isSaving}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-white hover:bg-slate-100 text-slate-700 font-semibold text-xs border border-slate-300 rounded shadow-2xs transition-colors disabled:opacity-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retake Image</span>
          </button>

          <button
            id="btn-use-this-image"
            type="button"
            onClick={onConfirm}
            disabled={isSaving}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-6 py-2.5 bg-[#004a99] hover:bg-[#003d80] active:bg-[#002b5c] text-white font-bold text-xs rounded shadow-xs transition-colors disabled:opacity-50"
          >
            {isSaving ? (
              <>
                <span className="w-3.5 h-3.5 border-2 border-white/20 border-t-white rounded-full animate-spin"></span>
                <span>Saving to Repository...</span>
              </>
            ) : (
              <>
                <Check className="w-4 h-4" />
                <span>Use This Image</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
