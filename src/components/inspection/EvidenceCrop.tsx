import React, { useEffect, useState } from 'react';
import type { NormalizedBox } from '../../types';
import { cropEvidence } from '../../services/cropService';

interface EvidenceCropProps {
  label: string;
  source: { url: string; box: NormalizedBox | null } | null;
  emptyText: string;
}

/** The part of a photo that a reading or finding rests on. */
export const EvidenceCrop: React.FC<EvidenceCropProps> = ({ label, source, emptyText }) => {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const key = source ? `${source.url.slice(0, 80)}|${source.url.length}|${JSON.stringify(source.box)}` : '';

  useEffect(() => {
    let live = true;
    setSrc(null);
    setFailed(false);
    if (source) {
      cropEvidence(source.url, source.box).then(
        (c) => live && setSrc(c.dataUrl),
        () => live && setFailed(true)
      );
    }
    return () => {
      live = false;
    };
  }, [key]);

  return (
    <figure className="min-w-0">
      <figcaption className="text-[10px] font-mono font-bold uppercase text-slate-600 mb-1">
        {label}
        {source && !source.box && ' (whole photo)'}
      </figcaption>
      <div className="h-24 border-2 border-[#111111] rounded bg-slate-100 flex items-center justify-center overflow-hidden">
        {src ? (
          <img src={src} alt={`${label} evidence`} className="max-w-full max-h-full object-contain" />
        ) : (
          <span className="text-[11px] text-slate-600 px-2 text-center">
            {failed ? 'Photo could not be loaded' : source ? 'Loading...' : emptyText}
          </span>
        )}
      </div>
    </figure>
  );
};
