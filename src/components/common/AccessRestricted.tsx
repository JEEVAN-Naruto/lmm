import React from 'react';
import { ShieldAlert, ArrowLeft } from 'lucide-react';

interface AccessRestrictedProps {
  onBackToDashboard: () => void;
  message?: string;
}

export const AccessRestricted: React.FC<AccessRestrictedProps> = ({
  onBackToDashboard,
  message = 'You do not have permission to access this section. Administrator privileges are required to view or configure this module.',
}) => {
  return (
    <div id="access-restricted-card" className="max-w-xl mx-auto my-12 bg-white border border-rose-200 rounded-lg p-8 shadow-xs">
      <div className="flex items-center gap-3 mb-4">
        <div className="w-10 h-10 rounded-md bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-700">
          <ShieldAlert className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-lg font-bold text-slate-900">Access Restricted</h2>
          <p className="text-xs text-slate-500 font-mono">STATUS: 403_FORBIDDEN_ROLE_MISMATCH</p>
        </div>
      </div>
      <p className="text-sm text-slate-600 mb-6 leading-relaxed">{message}</p>
      <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
        <span className="text-xs text-slate-400">Authorized Legal Metrology Network</span>
        <button
          id="btn-back-to-dashboard"
          type="button"
          onClick={onBackToDashboard}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-md transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Dashboard
        </button>
      </div>
    </div>
  );
};
