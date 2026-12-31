import React from 'react';
import type { PremiseDetails } from '../../types';

interface Props {
  value: PremiseDetails;
  onChange: (next: PremiseDetails) => void;
}

const FIELDS: Array<{ key: keyof PremiseDetails; label: string; placeholder: string; check?: RegExp; hint?: string }> = [
  { key: 'shop_name', label: 'Shop name', placeholder: 'e.g. Sri Balaji Provisions' },
  { key: 'proprietor', label: 'Proprietor', placeholder: 'Name of owner or person in charge' },
  { key: 'address', label: 'Address', placeholder: 'Street, area, city, PIN' },
  {
    key: 'gstin',
    label: 'GSTIN',
    placeholder: '15 characters',
    check: /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/,
    hint: 'This does not look like a 15-character GSTIN',
  },
  { key: 'fssai_license', label: 'Shop FSSAI licence', placeholder: '14 digits', check: /^\d{14}$/, hint: 'An FSSAI licence has 14 digits' },
  { key: 'batch_lot', label: 'Batch / lot inspected', placeholder: 'As printed on the pack' },
];

export const PremiseForm: React.FC<Props> = ({ value, onChange }) => (
  <fieldset className="bg-white border border-slate-200 rounded p-5 shadow-xs">
    <legend className="px-1 text-sm font-bold text-slate-900">Premises inspected</legend>
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      {FIELDS.map((f) => {
        const v = value[f.key] || '';
        const odd = Boolean(v && f.check && !f.check.test(v));
        return (
          <label key={f.key} className="text-xs font-semibold text-slate-800">
            {f.label}
            <input
              type="text"
              value={v}
              onChange={(e) => onChange({ ...value, [f.key]: f.key === 'gstin' ? e.target.value.toUpperCase().trim() : e.target.value })}
              placeholder={f.placeholder}
              aria-invalid={odd}
              className="mt-1 w-full px-3 py-2 text-xs font-normal bg-white border border-slate-400 rounded text-slate-900"
            />
            {odd && <span className="block mt-1 font-normal text-rose-800">{f.hint}</span>}
          </label>
        );
      })}
    </div>
  </fieldset>
);
