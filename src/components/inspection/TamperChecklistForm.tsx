import React from 'react';
import type { InspectionImage, TamperChecklist } from '../../types';
import { TAMPER_CHECKS } from '../../services/reviewPolicy';

interface Props {
  value: TamperChecklist;
  images: InspectionImage[];
  onChange: (next: TamperChecklist) => void;
}

/** Physical checks a camera cannot decide. Unanswered items leave the rule unverified. */
export const TamperChecklistForm: React.FC<Props> = ({ value, images, onChange }) => {
  const anyFound = Object.values(value.answers).includes('found');
  return (
    <fieldset className="bg-white border-2 border-[#111111] rounded p-4 space-y-3">
      <legend className="px-1 text-sm font-bold text-slate-900">Check the physical pack for tampering</legend>
      {TAMPER_CHECKS.map((c) => (
        <div key={c.key} className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-slate-900">
            {c.label} <span className="text-slate-600">({c.citation})</span>
          </span>
          <span className="flex gap-1.5" role="radiogroup" aria-label={c.label}>
            {(['not_found', 'found'] as const).map((a) => {
              const on = value.answers[c.key] === a;
              return (
                <button
                  key={a}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => onChange({ ...value, answers: { ...value.answers, [c.key]: a } })}
                  className={`px-3 py-1 font-bold rounded border-2 border-[#111111] ${
                    on ? (a === 'found' ? 'bg-rose-700 text-white' : 'bg-[#B8F22D] text-[#111111]') : 'bg-white text-slate-800'
                  }`}
                >
                  {a === 'found' ? 'Found' : 'Not found'}
                </button>
              );
            })}
          </span>
        </div>
      ))}
      {anyFound && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <label className="text-xs font-semibold text-slate-800">
            What you saw
            <input
              type="text"
              value={value.notes || ''}
              onChange={(e) => onChange({ ...value, notes: e.target.value })}
              placeholder="e.g. Rs. 60 sticker pasted over printed Rs. 50"
              className="mt-1 w-full px-3 py-2 font-normal bg-white border border-slate-400 rounded text-slate-900"
            />
          </label>
          <label className="text-xs font-semibold text-slate-800">
            Photo that shows it
            <select
              value={value.image_id || ''}
              onChange={(e) => onChange({ ...value, image_id: e.target.value || undefined })}
              className="mt-1 w-full px-2 py-2 font-normal bg-white border border-slate-400 rounded text-slate-900"
            >
              <option value="">No photo</option>
              {images.map((img, i) => (
                <option key={img.id} value={img.id}>
                  Photo {i + 1} ({img.image_type.replace('_', ' ')})
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
    </fieldset>
  );
};
