import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { dataService } from '../../services/dataService';
import { Inspection } from '../../types';
import { StatusBadge } from '../common/StatusBadge';
import { LoadingSpinner } from '../common/LoadingSpinner';
import { AccessRestricted } from '../common/AccessRestricted';
import { InspectionDetailModal } from '../reports/InspectionDetailModal';
import { FileSpreadsheet, Download, Printer, ShieldAlert, BarChart3, CheckCircle2, AlertTriangle, XCircle } from 'lucide-react';

interface ReportsSummaryPageProps {
  onBackToDashboard: () => void;
}

export const ReportsSummaryPage: React.FC<ReportsSummaryPageProps> = ({ onBackToDashboard }) => {
  const { isAdmin } = useAuth();
  const [inspections, setInspections] = useState<Inspection[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedInspection, setSelectedInspection] = useState<Inspection | null>(null);

  useEffect(() => {
    async function loadData() {
      setIsLoading(true);
      try {
        const data = await dataService.getInspections();
        setInspections(data);
      } catch (err) {
        console.error('Failed to load reports:', err);
      } finally {
        setIsLoading(false);
      }
    }
    loadData();
  }, []);

  if (!isAdmin) {
    return <AccessRestricted onBackToDashboard={onBackToDashboard} />;
  }

  const compliantCount = inspections.filter(i => i.status === 'compliant').length;
  const reviewCount = inspections.filter(i => i.status === 'needs_review').length;
  const violationCount = inspections.filter(i => i.status === 'potential_non_compliant').length;
  const avgScore = inspections.length > 0
    ? (inspections.reduce((acc, curr) => acc + curr.compliance_score, 0) / inspections.length).toFixed(1)
    : '0.0';

  return (
    <div id="admin-reports-page" className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">Legal Metrology Compliance Reports</h1>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-blue-100 text-[#004a99] font-bold uppercase">
              Admin Only
            </span>
          </div>
          <p className="text-xs text-slate-500">
            Enforcement audit records, statistical summaries, and statutory non-compliance registries
          </p>
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white hover:bg-slate-50 border border-slate-300 rounded shadow-2xs self-start"
        >
          <Printer className="w-3.5 h-3.5" />
          <span>Print Summary Register</span>
        </button>
      </div>

      {/* Aggregate Score Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded p-4 shadow-xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Total Audits</span>
          <div className="text-2xl font-bold text-slate-900 mt-1">{inspections.length}</div>
          <span className="text-[11px] text-slate-500">Field inspections logged</span>
        </div>

        <div className="bg-white border border-slate-200 rounded p-4 shadow-xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Average Compliance</span>
          <div className="text-2xl font-bold text-slate-900 mt-1">{avgScore}%</div>
          <span className="text-[11px] text-emerald-700 font-medium">Aggregate score</span>
        </div>

        <div className="bg-white border border-slate-200 rounded p-4 shadow-xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800">Pending Reviews</span>
          <div className="text-2xl font-bold text-amber-900 mt-1">{reviewCount}</div>
          <span className="text-[11px] text-amber-700 font-medium">Borderline declarations</span>
        </div>

        <div className="bg-white border border-slate-200 rounded p-4 shadow-xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-rose-800">Violations Issued</span>
          <div className="text-2xl font-bold text-rose-900 mt-1">{violationCount}</div>
          <span className="text-[11px] text-rose-700 font-medium">Rule non-compliances</span>
        </div>
      </div>

      {/* Reports Audit Register */}
      <div className="bg-white border border-slate-200 rounded shadow-xs overflow-hidden">
        <div className="p-4 bg-slate-50 border-b border-slate-200">
          <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
            Consolidated Statutory Inspection Register
          </h2>
        </div>

        {isLoading ? (
          <LoadingSpinner message="Generating report registry..." />
        ) : inspections.length === 0 ? (
          <div className="p-8 text-center text-slate-500 text-xs">
            No inspection reports recorded.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-500 font-semibold uppercase text-[10px] tracking-wider border-b border-slate-200">
                <tr>
                  <th scope="col" className="py-3 px-5">Inspection ID</th>
                  <th scope="col" className="py-3 px-5">Product Commodity</th>
                  <th scope="col" className="py-3 px-5">Inspector</th>
                  <th scope="col" className="py-3 px-5">Date</th>
                  <th scope="col" className="py-3 px-5">Score</th>
                  <th scope="col" className="py-3 px-5">Result</th>
                  <th scope="col" className="py-3 px-5 text-right">Audit Sheet</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {inspections.map((insp) => (
                  <tr key={insp.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3.5 px-5 font-mono font-bold text-slate-900">
                      {insp.inspection_id}
                    </td>
                    <td className="py-3.5 px-5 font-medium text-slate-900">
                      {insp.product?.product_name || 'Coca-Cola Beverage'}
                    </td>
                    <td className="py-3.5 px-5 text-slate-600">
                      {insp.inspector_name || 'Rajesh Sharma'}
                    </td>
                    <td className="py-3.5 px-5 text-slate-500">
                      {new Date(insp.inspection_date).toLocaleDateString('en-IN', {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric'
                      })}
                    </td>
                    <td className="py-3.5 px-5 font-mono font-bold text-slate-900">
                      {insp.compliance_score.toFixed(1)}%
                    </td>
                    <td className="py-3.5 px-5">
                      <StatusBadge status={insp.status} size="sm" />
                    </td>
                    <td className="py-3.5 px-5 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedInspection(insp)}
                        className="inline-flex items-center gap-1 text-[#004a99] hover:text-[#003d80] font-semibold text-xs hover:underline"
                      >
                        View Audit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <InspectionDetailModal
        isOpen={Boolean(selectedInspection)}
        onClose={() => setSelectedInspection(null)}
        inspection={selectedInspection}
      />
    </div>
  );
};
