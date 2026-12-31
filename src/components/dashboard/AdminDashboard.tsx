import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { dataService } from '../../services/dataService';
import { AdminDashboardMetrics, Inspection } from '../../types';
import { LoadingSpinner } from '../common/LoadingSpinner';
import { InspectionDetailModal } from '../reports/InspectionDetailModal';
import {
  ShieldAlert,
  Users,
  FileCheck,
  AlertOctagon,
  TrendingUp,
  BarChart3,
  Layers,
  ArrowRight,
  Printer,
  Calendar,
  AlertTriangle,
  CheckCircle2,
  FileText
} from 'lucide-react';

interface AdminDashboardProps {
  onNavigateToHistory: () => void;
  onNavigateToRules: () => void;
  onNavigateToInspectors: () => void;
  onNavigateToReports: () => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  onNavigateToHistory,
  onNavigateToRules,
  onNavigateToInspectors,
  onNavigateToReports,
}) => {
  const { user } = useAuth();
  const [metrics, setMetrics] = useState<AdminDashboardMetrics | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedInspection, setSelectedInspection] = useState<Inspection | null>(null);

  useEffect(() => {
    async function loadAdminData() {
      setIsLoading(true);
      try {
        const data = await dataService.getAdminMetrics();
        setMetrics(data);
      } catch (err) {
        console.error('Failed to load admin metrics:', err);
      } finally {
        setIsLoading(false);
      }
    }
    loadAdminData();
  }, []);

  if (isLoading || !metrics) {
    return <LoadingSpinner message="Calculating enforcement analytics & executive metrics..." size="lg" />;
  }

  return (
    <div id="admin-dashboard" className="space-y-6">
      {/* Executive Overview Header */}
      <div className="nb-card-lg p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white">
        <div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 bg-[#FF7A9A] text-[#111111] border-2 border-[#111111] shadow-[2px_2px_0_#111111] font-mono text-[10px] font-bold uppercase tracking-wider mb-2">
            <ShieldAlert className="w-3.5 h-3.5 text-[#111111]" />
            Directorate Enforcement Console &amp; Governance
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold uppercase text-[#111111] tracking-tight">
            Directorate Compliance Intelligence
          </h1>
          <p className="font-mono text-xs text-slate-700 mt-1">
            Macro enforcement trends, statutory non-compliance registries, and officer activity monitoring.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="nb-btn inline-flex items-center gap-1.5 px-4 py-2.5 text-xs uppercase text-[#111111] bg-[#FFE14D] rounded-md"
          >
            <Printer className="w-3.5 h-3.5 text-[#111111]" />
            <span>Print Summary</span>
          </button>
        </div>
      </div>

      {/* Vibrant Neo-Brutalist KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Total Inspections */}
        <div className="bg-[#B8F22D] p-4 border-[2.5px] border-[#111111] rounded-md shadow-[4px_4px_0_#111111]">
          <div className="flex items-center justify-between mb-1">
            <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#111111]">Total Audits</span>
            <FileCheck className="w-4 h-4 text-[#111111]" />
          </div>
          <div className="text-3xl font-extrabold text-[#111111]">{metrics.totalInspections}</div>
          <p className="font-mono text-[10px] font-bold text-[#111111] mt-2 pt-2 border-t-2 border-[#111111]/20">All Regional Commands</p>
        </div>

        {/* Aggregate Compliance Rate */}
        <div className="bg-[#45D6B5] p-4 border-[2.5px] border-[#111111] rounded-md shadow-[4px_4px_0_#111111]">
          <div className="flex items-center justify-between mb-1">
            <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#111111]">Compliance Rate</span>
            <CheckCircle2 className="w-4 h-4 text-[#111111]" />
          </div>
          <div className="text-3xl font-extrabold text-[#111111]">{metrics.overallComplianceRate}%</div>
          <div className="w-full bg-white border-2 border-[#111111] rounded-full h-3 mt-2 overflow-hidden">
            <div
              className="bg-[#111111] h-full"
              style={{ width: `${metrics.overallComplianceRate}%` }}
            />
          </div>
        </div>

        {/* Total Violations */}
        <div className="bg-[#FF7A9A] p-4 border-[2.5px] border-[#111111] rounded-md shadow-[4px_4px_0_#111111]">
          <div className="flex items-center justify-between mb-1">
            <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#111111]">Flagged Violations</span>
            <AlertOctagon className="w-4 h-4 text-[#111111]" />
          </div>
          <div className="text-3xl font-extrabold text-[#111111]">{metrics.totalViolations}</div>
          <p className="font-mono text-[10px] font-bold text-[#111111] mt-2 pt-2 border-t-2 border-[#111111]/20">Breaches of Rules 2011 / FSSAI</p>
        </div>

        {/* Active Officers */}
        <div className="bg-[#8B5CF6] p-4 border-[2.5px] border-[#111111] rounded-md shadow-[4px_4px_0_#111111] text-white">
          <div className="flex items-center justify-between mb-1">
            <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-white">Authorized Officers</span>
            <Users className="w-4 h-4 text-[#FFE14D]" />
          </div>
          <div className="text-3xl font-extrabold text-white">{metrics.totalOfficers}</div>
          <p className="font-mono text-[10px] font-bold text-[#FFE14D] mt-2 pt-2 border-t-2 border-white/25">Active Field Inspectors</p>
        </div>
      </div>

      {/* Two Column Grid: Top Breached Rules & Top Flagged Categories */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Most Cited Non-Compliant Rules */}
        <div className="bg-white border border-slate-200 rounded shadow-xs p-5 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-slate-100">
            <div>
              <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600" />
                Most-Cited Statutory Rule Violations
              </h2>
              <p className="text-[11px] text-slate-400">Rules with highest non-compliance count in field audits</p>
            </div>
            <button
              type="button"
              onClick={onNavigateToRules}
              className="text-[11px] font-semibold text-[#004a99] hover:underline flex items-center gap-1"
            >
              <span>Manage Rules</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>

          <div className="space-y-3">
            {metrics.mostCitedRules.map((rule, idx) => (
              <div key={rule.rule_id} className="p-3 bg-slate-50 border border-slate-200 rounded">
                <div className="flex items-center justify-between text-xs mb-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-slate-800 bg-white px-1.5 py-0.5 rounded border border-slate-300">
                      {rule.rule_id}
                    </span>
                    <span className="font-semibold text-slate-900">{rule.rule_name}</span>
                  </div>
                  <span className="font-mono font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded border border-rose-200 text-[11px]">
                    {rule.violationCount} Violations
                  </span>
                </div>
                <div className="flex items-center justify-between text-[10px] text-slate-500">
                  <span>Category: {rule.category}</span>
                  <span>Legal Act Citation: Rules 2011</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Most-Flagged Commodity Categories */}
        <div className="bg-white border border-slate-200 rounded shadow-xs p-5 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-slate-100">
            <div>
              <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                <Layers className="w-4 h-4 text-[#004a99]" />
                Commodity Category Risk Matrix
              </h2>
              <p className="text-[11px] text-slate-400">Violation density by packaged commodity sector</p>
            </div>
            <button
              type="button"
              onClick={onNavigateToReports}
              className="text-[11px] font-semibold text-[#004a99] hover:underline flex items-center gap-1"
            >
              <span>Detailed Report</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>

          <div className="space-y-3">
            {metrics.mostFlaggedCategories.map((cat) => (
              <div key={cat.category} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-800 uppercase font-mono text-[11px]">
                    {cat.category}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] text-slate-500">({cat.count} Audits)</span>
                    <span className="font-mono font-bold text-slate-900">{cat.violationRate}% Non-Compliant</span>
                  </div>
                </div>
                <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                  <div
                    className={`h-2 rounded-full ${
                      cat.violationRate > 50
                        ? 'bg-rose-500'
                        : cat.violationRate > 25
                        ? 'bg-amber-500'
                        : 'bg-emerald-500'
                    }`}
                    style={{ width: `${Math.max(cat.violationRate, 6)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Inspector Activity Roster */}
      <div className="bg-white border border-slate-200 rounded shadow-xs overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
              <Users className="w-4 h-4 text-[#004a99]" />
              Field Officer Enforcement Register & Performance
            </h2>
            <p className="text-xs text-slate-400">
              Audit volume, compliant verifications, and active assignments across officers
            </p>
          </div>
          <button
            type="button"
            onClick={onNavigateToInspectors}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#004a99] hover:underline"
          >
            <span>Manage Officers</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-slate-50 text-slate-500 font-semibold uppercase text-[10px] tracking-wider border-b border-slate-200">
              <tr>
                <th scope="col" className="py-3 px-6">Officer Name</th>
                <th scope="col" className="py-3 px-6">Officer ID</th>
                <th scope="col" className="py-3 px-6">Total Audits</th>
                <th scope="col" className="py-3 px-6">Compliant (Passed)</th>
                <th scope="col" className="py-3 px-6">Violations Logged</th>
                <th scope="col" className="py-3 px-6">Last Active</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {metrics.inspectorActivity.map((officer) => (
                <tr key={officer.inspector_id} className="hover:bg-slate-50 transition-colors">
                  <td className="py-3.5 px-6 font-semibold text-slate-900">
                    {officer.inspector_name}
                  </td>
                  <td className="py-3.5 px-6 font-mono text-[11px] text-slate-500">
                    {officer.inspector_id}
                  </td>
                  <td className="py-3.5 px-6 font-mono font-bold text-slate-900">
                    {officer.totalInspections}
                  </td>
                  <td className="py-3.5 px-6 font-mono text-emerald-700 font-semibold">
                    {officer.compliant}
                  </td>
                  <td className="py-3.5 px-6 font-mono text-rose-700 font-semibold">
                    {officer.violations}
                  </td>
                  <td className="py-3.5 px-6 text-slate-500 text-xs">
                    {new Date(officer.lastActive).toLocaleDateString('en-IN', {
                      year: 'numeric',
                      month: 'short',
                      day: 'numeric',
                    })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
