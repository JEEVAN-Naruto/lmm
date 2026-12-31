import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { dataService } from '../../services/dataService';
import { Inspection, InspectorDashboardMetrics } from '../../types';
import { StatusBadge } from '../common/StatusBadge';
import { LoadingSpinner } from '../common/LoadingSpinner';
import { InspectionDetailModal } from '../reports/InspectionDetailModal';
import {
  PlusCircle,
  FileText,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  ShieldCheck,
  TrendingUp,
  Clock,
  Calendar,
  Layers,
  Sparkles
} from 'lucide-react';

interface InspectorDashboardProps {
  onStartNewInspection: () => void;
  onResumeInspection?: (draftId: string) => void;
  onViewAllHistory: () => void;
}

export const InspectorDashboard: React.FC<InspectorDashboardProps> = ({
  onStartNewInspection,
  onResumeInspection,
  onViewAllHistory,
}) => {
  const { user } = useAuth();
  const [metrics, setMetrics] = useState<InspectorDashboardMetrics | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedInspection, setSelectedInspection] = useState<Inspection | null>(null);

  useEffect(() => {
    async function loadDashboardData() {
      if (!user) return;
      setIsLoading(true);
      try {
        const data = await dataService.getInspectorMetrics(user);
        setMetrics(data);
      } catch (err) {
        console.error('Failed to load inspector metrics:', err);
      } finally {
        setIsLoading(false);
      }
    }
    loadDashboardData();
  }, [user]);

  if (isLoading || !metrics) {
    return <LoadingSpinner message="Retrieving officer inspection ledger & metrics..." size="lg" />;
  }

  const drafts = metrics.recentInspections.filter((i) => i.status === 'draft');

  return (
    <div id="inspector-dashboard" className="space-y-6">
      {/* Top Welcome Banner */}
      <div className="nb-card-lg p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white">
        <div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 bg-[#8B5CF6] text-white border-2 border-[#111111] shadow-[2px_2px_0_#111111] font-mono text-[10px] font-bold uppercase tracking-wider mb-2">
            <ShieldCheck className="w-3.5 h-3.5 text-[#FFE14D]" />
            Legal Metrology Officer Console
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold uppercase text-[#111111] tracking-tight">
            Welcome, {user?.full_name || 'Inspector Officer'}
          </h1>
          <p className="font-mono text-xs text-slate-700 mt-1">
            Packaged commodity compliance inspection register &amp; field verification portal.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            id="btn-new-inspection-primary"
            type="button"
            onClick={onStartNewInspection}
            className="nb-btn w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 bg-[#B8F22D] text-[#111111] font-extrabold uppercase tracking-wider text-xs rounded-md"
          >
            <PlusCircle className="w-4 h-4" />
            <span>New Inspection</span>
          </button>
        </div>
      </div>

      {/* Pending Draft Notice (if any) */}
      {drafts.length > 0 && onResumeInspection && (
        <div className="p-4 bg-[#FFE14D] border-[2.5px] border-[#111111] shadow-[4px_4px_0_#111111] rounded-md flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-md bg-white border-2 border-[#111111] shadow-[2px_2px_0_#111111] flex items-center justify-center shrink-0">
              <Clock className="w-4 h-4 text-[#111111]" />
            </div>
            <div>
              <div className="text-xs font-extrabold uppercase text-[#111111]">
                You have {drafts.length} incomplete inspection draft{drafts.length > 1 ? 's' : ''} in progress.
              </div>
              <p className="text-[11px] font-mono text-[#111111]">
                Latest draft: <span className="font-bold underline">{drafts[0].inspection_id}</span> ({drafts[0].product?.product_name || 'Packaged Commodity'})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onResumeInspection(drafts[0].id)}
            className="nb-btn px-4 py-2 bg-[#8B5CF6] text-white text-xs uppercase rounded-md whitespace-nowrap"
          >
            Resume Inspection →
          </button>
        </div>
      )}

      {/* Vibrant Neo-Brutalist Statistics Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Total Inspections */}
        <div className="bg-[#B8F22D] p-4 border-[2.5px] border-[#111111] rounded-md shadow-[4px_4px_0_#111111]">
          <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#111111] mb-1">
            Assigned Field Audits
          </div>
          <div className="text-3xl font-extrabold text-[#111111]">
            {metrics.totalInspections}
          </div>
          <div className="flex items-center justify-between font-mono text-[10px] font-bold text-[#111111] mt-2 pt-2 border-t-2 border-[#111111]/20">
            <span>Official Register</span>
            <span className="px-1.5 py-0.5 bg-white border border-[#111111] rounded">{metrics.complianceRate}% Passed</span>
          </div>
        </div>

        {/* Compliant */}
        <div className="bg-[#45D6B5] p-4 border-[2.5px] border-[#111111] rounded-md shadow-[4px_4px_0_#111111]">
          <div className="flex items-center justify-between mb-1">
            <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#111111]">
              Compliant
            </span>
            <CheckCircle2 className="w-4 h-4 text-[#111111]" />
          </div>
          <div className="text-3xl font-extrabold text-[#111111]">
            {metrics.compliantCount}
          </div>
          <p className="font-mono text-[10px] font-bold text-[#111111] mt-2 pt-2 border-t-2 border-[#111111]/20">Rule 6 &amp; FSSAI Verified</p>
        </div>

        {/* Needs Review */}
        <div className="bg-[#FFE14D] p-4 border-[2.5px] border-[#111111] rounded-md shadow-[4px_4px_0_#111111]">
          <div className="flex items-center justify-between mb-1">
            <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#111111]">
              Needs Review
            </span>
            <AlertTriangle className="w-4 h-4 text-[#111111]" />
          </div>
          <div className="text-3xl font-extrabold text-[#111111]">
            {metrics.needsReviewCount}
          </div>
          <p className="font-mono text-[10px] font-bold text-[#111111] mt-2 pt-2 border-t-2 border-[#111111]/20">Requires Officer Audit</p>
        </div>

        {/* Potential Non-Compliant */}
        <div className="bg-[#FF7A9A] p-4 border-[2.5px] border-[#111111] rounded-md shadow-[4px_4px_0_#111111]">
          <div className="flex items-center justify-between mb-1">
            <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#111111]">
              Non-Compliant
            </span>
            <XCircle className="w-4 h-4 text-[#111111]" />
          </div>
          <div className="text-3xl font-extrabold text-[#111111]">
            {metrics.potentialNonCompliantCount}
          </div>
          <p className="font-mono text-[10px] font-bold text-[#111111] mt-2 pt-2 border-t-2 border-[#111111]/20">Actionable Violations</p>
        </div>
      </div>

      {/* Weekly Activity Heatstrip */}
      {metrics.recentActivityTimeline.length > 0 && (
        <div className="bg-white border border-slate-200 rounded shadow-xs p-5">
          <div className="flex items-center justify-between pb-3 mb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#004a99]" />
              <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                7-Day Field Inspection Activity Cadence
              </h2>
            </div>
            <span className="text-[10px] text-slate-400">Weekly Pace</span>
          </div>

          <div className="grid grid-cols-7 gap-2">
            {metrics.recentActivityTimeline.map((day) => (
              <div
                key={day.date}
                className={`p-2.5 rounded border text-center ${
                  day.count > 0 ? 'bg-blue-50/60 border-blue-200' : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="text-[10px] font-medium text-slate-500 uppercase truncate">
                  {day.date.split(',')[0]}
                </div>
                <div className="text-base font-bold font-mono text-slate-900 my-0.5">
                  {day.count}
                </div>
                <div className="flex items-center justify-center gap-1 text-[9px] font-mono">
                  <span className="text-emerald-700" title="Compliant">✓{day.compliant}</span>
                  {day.nonCompliant > 0 && (
                    <span className="text-rose-700" title="Violations">✗{day.nonCompliant}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Recent Inspections Table */}
      <div className="bg-white border border-slate-200 rounded shadow-xs overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-800 uppercase tracking-wider">
              Recent Field Inspections
            </h2>
            <p className="text-xs text-slate-400">
              Latest field checks recorded across packaged commodities
            </p>
          </div>
          <button
            id="btn-view-all-history"
            type="button"
            onClick={onViewAllHistory}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#004a99] hover:text-[#003d80] hover:underline"
          >
            <span>View All History</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>

        {metrics.recentInspections.length === 0 ? (
          <div className="p-8 text-center text-slate-500 text-sm">
            No inspection records found. Click "+ New Inspection" to start.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-500 font-semibold uppercase text-[10px] tracking-wider border-b border-slate-200">
                <tr>
                  <th scope="col" className="py-3 px-6">Inspection ID</th>
                  <th scope="col" className="py-3 px-6">Product</th>
                  <th scope="col" className="py-3 px-6">Date</th>
                  <th scope="col" className="py-3 px-6">Result</th>
                  <th scope="col" className="py-3 px-6">Inspector</th>
                  <th scope="col" className="py-3 px-6 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {metrics.recentInspections.map((insp) => (
                  <tr key={insp.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3.5 px-6 font-mono font-bold text-slate-900 text-xs">
                      {insp.inspection_id}
                    </td>
                    <td className="py-3.5 px-6 font-medium">
                      <div className="text-slate-900 font-semibold">
                        {insp.commodity_identification?.product_name || insp.product?.product_name || 'Packaged Commodity'}
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono">
                        GTIN: {insp.product?.barcode || '8901764012297'}
                      </div>
                    </td>
                    <td className="py-3.5 px-6 text-slate-500 whitespace-nowrap text-xs">
                      {new Date(insp.inspection_date).toLocaleDateString('en-IN', {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric'
                      })}
                    </td>
                    <td className="py-3.5 px-6 whitespace-nowrap">
                      <StatusBadge status={insp.status} size="sm" />
                    </td>
                    <td className="py-3.5 px-6 text-slate-600 whitespace-nowrap text-xs">
                      {insp.inspector_name || 'Inspector Officer'}
                    </td>
                    <td className="py-3.5 px-6 text-right whitespace-nowrap">
                      {!insp.finalized_at && (insp.status === 'draft' || insp.workflow_state) && onResumeInspection ? (
                        <button
                          type="button"
                          onClick={() => onResumeInspection(insp.id)}
                          className="inline-flex items-center gap-1 text-[#004a99] hover:text-[#003d80] font-bold text-xs bg-blue-50 hover:bg-blue-100 px-2 py-0.5 rounded border border-blue-200 transition-colors"
                        >
                          <span>Resume →</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setSelectedInspection(insp)}
                          className="inline-flex items-center gap-1 text-[#004a99] hover:text-[#003d80] font-semibold text-xs transition-colors hover:underline"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>View</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Report Modal */}
      <InspectionDetailModal
        isOpen={Boolean(selectedInspection)}
        onClose={() => setSelectedInspection(null)}
        inspection={selectedInspection}
      />
    </div>
  );
};
