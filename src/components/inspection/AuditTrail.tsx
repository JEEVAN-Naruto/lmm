import React, { useEffect, useState } from 'react';
import type { AuditEntry } from '../../types';
import { dataService } from '../../services/dataService';
import { onQueueChange } from '../../services/syncQueue';

const LABELS: Record<string, string> = {
  INSPECTION_STARTED: 'Inspection started',
  IMAGE_CAPTURED: 'Photo captured',
  IMAGE_REMOVED: 'Photo removed from the inspection (file kept)',
  SUBMITTED_AS_PHYSICALLY_ILLEGIBLE: 'Photo submitted as a physically illegible pack',
  EXTRACTED: 'Label read',
  FIELD_REVIEWED: 'Declaration reviewed',
  TAMPER_CHECK: 'Tamper checklist recorded',
  RULES_EVALUATED: 'Rules evaluated',
  RULE_OVERRIDDEN: 'Finding changed by officer',
  REPORT_GENERATED: 'Report generated',
  FINALIZED: 'Finalized',
};

/** Chain of custody for one inspection, with the result of re-checking every hash. */
export const AuditTrail: React.FC<{ inspectionId: string }> = ({ inspectionId }) => {
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [chain, setChain] = useState<Awaited<ReturnType<typeof dataService.verifyAuditChain>>>(null);

  useEffect(() => {
    let live = true;
    const load = async () => {
      const [list, verdict] = await Promise.all([dataService.getAuditTrail(inspectionId), dataService.verifyAuditChain()]);
      if (!live) return;
      setEntries(list);
      setChain(verdict);
    };
    void load();
    const stop = onQueueChange(() => void load());
    return () => {
      live = false;
      stop();
    };
  }, [inspectionId]);

  return (
    <section className="bg-white border-2 border-[#111111] rounded p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-slate-900">Chain of custody</h3>
        {chain && (
          <span
            className={`px-2 py-0.5 text-[11px] font-mono font-bold border border-[#111111] rounded ${
              chain.valid ? 'bg-[#B8F22D] text-[#111111]' : 'bg-rose-700 text-white'
            }`}
          >
            {chain.valid ? `All ${chain.entries} log entries intact` : `Log altered at entry ${chain.broken_at_seq}`}
          </span>
        )}
      </div>
      {entries.length === 0 ? (
        <p className="text-xs text-slate-700">Entries appear here once this device reaches the server.</p>
      ) : (
        <div className="overflow-x-auto max-h-72 overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b-2 border-[#111111] text-slate-900">
                <th scope="col" className="py-1 pr-3">Time (IST)</th>
                <th scope="col" className="py-1 pr-3">Event</th>
                <th scope="col" className="py-1">Entry hash</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.event_id} className="border-b border-slate-200 text-slate-800">
                  <td className="py-1 pr-3 font-mono whitespace-nowrap">{e.recorded_at_ist.slice(0, 19).replace('T', ' ')}</td>
                  <td className="py-1 pr-3">
                    {LABELS[e.event_type] ?? e.event_type}
                    {typeof e.payload.field === 'string' && `: ${e.payload.field.replace(/_/g, ' ')}`}
                    {typeof e.payload.rule_id === 'string' && `: ${e.payload.rule_id}`}
                  </td>
                  <td className="py-1 font-mono" title={e.entry_hash}>{e.entry_hash.slice(0, 16)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
