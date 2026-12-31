import React from 'react';
import type { Inspection, WorkflowState } from '../../types';

const LABELS: Record<WorkflowState, [string, string]> = {
  captured_offline: ['Captured offline', 'bg-[#FFE14D]'],
  queued: ['Queued', 'bg-slate-200'],
  extracted: ['Extracted', 'bg-[#45D6B5]'],
  needs_review: ['Needs review', 'bg-orange-200'],
  finalized: ['Finalized', 'bg-[#B8F22D]'],
};

export const WorkflowBadge: React.FC<{ inspection: Inspection }> = ({ inspection }) => {
  const state = inspection.finalized_at ? 'finalized' : inspection.workflow_state;
  if (!state) return null;
  const [label, bg] = LABELS[state];
  return (
    <span className={`inline-block mt-1 px-1.5 py-0.5 rounded border border-[#111111] text-[10px] font-mono font-bold text-[#111111] whitespace-nowrap ${bg}`}>
      {label}
    </span>
  );
};
