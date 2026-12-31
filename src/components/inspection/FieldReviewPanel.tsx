import React, { useMemo, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import type {
  ExtractedDeclarationField,
  FieldReview,
  InspectionImage,
  LabelExtractionResult,
  OverrideReasonCode,
} from '../../types';
import { CRITICAL_FIELDS, fieldsNeedingReview, REASON_LABELS } from '../../services/reviewPolicy';
import { evidenceSources } from '../../services/cropService';
import { EvidenceCrop } from './EvidenceCrop';

export type ReviewDecision = { action: FieldReview['action']; reason_code?: OverrideReasonCode; value?: string };

interface FieldReviewPanelProps {
  result: LabelExtractionResult;
  images: InspectionImage[];
  onDecide: (fieldKey: string, decision: ReviewDecision) => void;
}

const OUTCOME: Record<FieldReview['action'], string> = {
  confirmed: 'Confirmed',
  corrected: 'Corrected',
  unreadable: 'Marked unreadable',
  not_present: 'Marked not on the pack',
};

const FieldCard: React.FC<{
  field: ExtractedDeclarationField;
  images: InspectionImage[];
  result: LabelExtractionResult;
  onDecide: FieldReviewPanelProps['onDecide'];
}> = ({ field, images, result, onDecide }) => {
  const [value, setValue] = useState(field.value === null ? '' : String(field.value));
  const [reason, setReason] = useState<OverrideReasonCode | ''>('');
  const observed = field.status !== 'not_observed';
  const changed = value.trim() !== (field.value === null ? '' : String(field.value));
  const sources = evidenceSources(field, images, result.image_processing);
  const btn = 'px-3 py-1.5 text-xs font-bold rounded border-2 border-[#111111] disabled:opacity-40 disabled:cursor-not-allowed';

  return (
    <div data-field={field.field_key} className="p-4 bg-white border-2 border-[#111111] rounded space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-bold text-slate-900">{field.field_name}</h4>
        <span className="text-[11px] font-mono text-slate-700">
          {observed ? `${Math.round(field.confidence * 100)}% sure` : 'Not found in the photos'}
          {field.quality_tier === 'ENHANCE' && ' · read from a restored photo'}
        </span>
      </div>

      {observed && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <EvidenceCrop label="Original" source={sources.original} emptyText="No photo linked" />
            <EvidenceCrop label="Enhanced" source={sources.enhanced} emptyText="Not needed: the original was clear" />
          </div>
          <p className="text-xs text-slate-700 break-words">
            Read as: <span className="font-mono text-slate-900">{field.raw_text || field.evidence_text || '(nothing)'}</span>
          </p>
        </>
      )}

      <label className="block text-xs font-semibold text-slate-800">
        Value
        <input
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Type what the pack says"
          className="mt-1 w-full px-3 py-2 text-sm font-normal bg-white border border-slate-400 rounded text-slate-900"
        />
      </label>
      {(field.alternate_readings?.length ?? 0) > 1 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-700">
          The readings disagree:
          {field.alternate_readings!.map((r) => (
            <button key={r} type="button" onClick={() => setValue(r)} className="px-2 py-0.5 font-mono bg-[#FFE14D] text-[#111111] border border-[#111111] rounded">
              {r}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs font-semibold text-slate-800">
          Reason
          <select
            value={reason}
            onChange={(e) => setReason(e.target.value as OverrideReasonCode)}
            className="block mt-1 px-2 py-1.5 text-xs font-normal bg-white border border-slate-400 rounded text-slate-900"
          >
            <option value="">Choose for a correction or unreadable</option>
            {Object.entries(REASON_LABELS)
              .filter(([k]) => k !== 'not_present_on_pack')
              .map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
          </select>
        </label>
        {changed ? (
          <button
            type="button"
            disabled={!value.trim() || !reason}
            onClick={() => onDecide(field.field_key, { action: 'corrected', reason_code: reason as OverrideReasonCode, value })}
            className={`${btn} bg-[#B8F22D] text-[#111111]`}
          >
            Save correction
          </button>
        ) : (
          observed && (
            <button type="button" onClick={() => onDecide(field.field_key, { action: 'confirmed' })} className={`${btn} bg-[#B8F22D] text-[#111111]`}>
              Confirm reading
            </button>
          )
        )}
        <button
          type="button"
          disabled={!reason}
          onClick={() => onDecide(field.field_key, { action: 'unreadable', reason_code: reason as OverrideReasonCode })}
          className={`${btn} bg-white text-[#111111]`}
        >
          Mark unreadable
        </button>
        <button
          type="button"
          onClick={() => onDecide(field.field_key, { action: 'not_present', reason_code: 'not_present_on_pack' })}
          className={`${btn} bg-white text-rose-800`}
          title="Only after checking every side of the physical pack"
        >
          Not on the pack
        </button>
      </div>
    </div>
  );
};

/** Stage 4: the officer settles every reading the machine could not verify. */
export const FieldReviewPanel: React.FC<FieldReviewPanelProps> = ({ result, images, onDecide }) => {
  const pending = useMemo(
    () => fieldsNeedingReview(result.fields, result.commodity_identification?.category),
    [result]
  );
  const [reopened, setReopened] = useState<string | null>(null);
  const settled = result.fields.filter(
    (f) => CRITICAL_FIELDS.includes(f.field_key) && !pending.includes(f) && (f.review || f.status !== 'not_observed')
  );

  return (
    <div className="p-4 space-y-5">
      <div>
        <h3 className="text-sm font-bold text-slate-900">
          {pending.length > 0 ? `${pending.length} declaration(s) need your check` : 'Every declaration is settled'}
        </h3>
        <p className="text-xs text-slate-700 mt-1">
          Anything left here stays unverified. It is never counted as a violation.
        </p>
      </div>

      {pending.map((f) => (
        <FieldCard key={`${f.field_key}-${f.value}`} field={f} images={images} result={result} onDecide={onDecide} />
      ))}

      {settled.length > 0 && (
        <div>
          <h3 className="text-sm font-bold text-slate-900 mb-2">Settled</h3>
          <ul className="border-2 border-[#111111] rounded divide-y divide-slate-300 bg-white">
            {settled.map((f) =>
              reopened === f.field_key ? (
                <li key={f.field_key} className="p-2">
                  <FieldCard
                    field={f}
                    images={images}
                    result={result}
                    onDecide={(k, d) => {
                      setReopened(null);
                      onDecide(k, d);
                    }}
                  />
                </li>
              ) : (
                <li key={f.field_key} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
                  <span className="min-w-0">
                    <CheckCircle2 className="inline w-3.5 h-3.5 mr-1.5 text-emerald-700" />
                    <span className="font-semibold text-slate-900">{f.field_name}</span>{' '}
                    <span className="text-slate-700 break-words">{f.value === null ? '' : String(f.value).slice(0, 110)}</span>
                  </span>
                  <span className="flex items-center gap-2 shrink-0 text-slate-700">
                    {f.review ? OUTCOME[f.review.action] : `Read clearly, ${Math.round(f.confidence * 100)}%`}
                    <button type="button" onClick={() => setReopened(f.field_key)} className="underline font-semibold text-slate-900">
                      Change
                    </button>
                  </span>
                </li>
              )
            )}
          </ul>
        </div>
      )}
    </div>
  );
};
