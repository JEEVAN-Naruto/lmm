import React from 'react';
import { InspectionStatus, VerificationStatus } from '../../types';
import { CheckCircle2, AlertTriangle, XCircle, Tag, ShieldCheck } from 'lucide-react';

interface StatusBadgeProps {
  status: InspectionStatus | VerificationStatus | 'active' | 'inactive';
  size?: 'sm' | 'md' | 'lg';
  showIcon?: boolean;
}

const BASE =
  'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border-2 border-[#111111] shadow-[2px_2px_0_#111111] font-mono text-[10px] font-bold uppercase tracking-wider whitespace-nowrap';

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status, showIcon = false }) => {
  switch (status) {
    case 'draft':
      return (
        <span id="badge-draft" className={`${BASE} bg-[#FFFDF5] text-[#111111]`}>
          <span className="w-2 h-2 rounded-full bg-[#111111]" />
          <span>Draft</span>
        </span>
      );

    case 'analyzing':
      return (
        <span id="badge-analyzing" className={`${BASE} bg-[#60D5FA] text-[#111111]`}>
          <span className="w-2 h-2 rounded-full bg-[#111111] animate-pulse" />
          <span>Analyzing</span>
        </span>
      );

    case 'compliant':
      return (
        <span id="badge-compliant" className={`${BASE} bg-[#45D6B5] text-[#111111]`}>
          {showIcon && <CheckCircle2 className="w-3 h-3 text-[#111111] shrink-0" />}
          <span>Compliant</span>
        </span>
      );

    case 'needs_review':
      return (
        <span id="badge-needs-review" className={`${BASE} bg-[#FFE14D] text-[#111111]`}>
          {showIcon && <AlertTriangle className="w-3 h-3 text-[#111111] shrink-0" />}
          <span>Needs Review</span>
        </span>
      );

    case 'potential_non_compliant':
      return (
        <span id="badge-potential-non-compliant" className={`${BASE} bg-[#FF7A9A] text-[#111111]`}>
          {showIcon && <XCircle className="w-3 h-3 text-[#111111] shrink-0" />}
          <span>Non-Compliant</span>
        </span>
      );

    case 'demo_data':
      return (
        <span id="badge-demo-data" className={`${BASE} bg-[#FFE14D] text-[#111111]`}>
          {showIcon && <Tag className="w-3 h-3 text-[#111111] shrink-0" />}
          <span>DEMO DATA</span>
        </span>
      );

    case 'unverified':
      return (
        <span id="badge-unverified" className={`${BASE} bg-white text-[#111111] border-dashed`}>
          <span>Not Verified</span>
        </span>
      );

    case 'under_review':
      return (
        <span id="badge-under-review" className={`${BASE} bg-[#8B5CF6] text-white`}>
          <span>Under Review</span>
        </span>
      );

    case 'verified':
      return (
        <span id="badge-verified" className={`${BASE} bg-[#B8F22D] text-[#111111]`}>
          {showIcon && <ShieldCheck className="w-3 h-3 text-[#111111] shrink-0" />}
          <span>Verified Spec</span>
        </span>
      );

    case 'active':
      return (
        <span id="badge-active" className={`${BASE} bg-[#B8F22D] text-[#111111]`}>
          <span className="w-2 h-2 rounded-full bg-[#111111]" />
          <span>Active</span>
        </span>
      );

    case 'inactive':
      return (
        <span id="badge-inactive" className={`${BASE} bg-slate-200 text-[#111111]`}>
          <span className="w-2 h-2 rounded-full bg-slate-600" />
          <span>Inactive</span>
        </span>
      );

    default:
      return (
        <span id="badge-default" className={`${BASE} bg-white text-[#111111]`}>
          <span>{status}</span>
        </span>
      );
  }
};
