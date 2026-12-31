import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../../context/AuthContext';
import { dataService } from '../../services/dataService';
import { Inspection, InspectionSearchFilters } from '../../types';
import { StatusBadge } from '../common/StatusBadge';
import { LoadingSpinner } from '../common/LoadingSpinner';
import { WorkflowBadge } from '../common/WorkflowBadge';
import { InspectionDetailModal } from '../reports/InspectionDetailModal';
import {
  Search,
  Filter,
  FileText,
  Calendar,
  PlusCircle,
  Download,
  ShieldCheck,
  RefreshCw,
  X,
  FileSpreadsheet,
  Layers,
  UserCheck
} from 'lucide-react';

interface InspectionHistoryPageProps {
  onStartNewInspection: () => void;
  onResumeInspection?: (draftId: string) => void;
}

export const InspectionHistoryPage: React.FC<InspectionHistoryPageProps> = ({
  onStartNewInspection,
  onResumeInspection,
}) => {
  const { user, isAdmin } = useAuth();
  const [inspections, setInspections] = useState<Inspection[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedInspection, setSelectedInspection] = useState<Inspection | null>(null);

  // Filters State
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [brandFilter, setBrandFilter] = useState('all');
  const [officerFilter, setOfficerFilter] = useState('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);

  const executeSearch = useCallback(async () => {
    if (!user) return;
    setIsLoading(true);
    try {
      const filters: InspectionSearchFilters = {
        query: searchQuery,
        status: statusFilter,
        category: categoryFilter,
        brand: brandFilter,
        inspectorName: officerFilter,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
      };

      const results = await dataService.searchInspections(filters, user, isAdmin);
      setInspections(results);
    } catch (err) {
      console.error('Failed to query inspection history:', err);
    } finally {
      setIsLoading(false);
    }
  }, [user, isAdmin, searchQuery, statusFilter, categoryFilter, brandFilter, officerFilter, startDate, endDate]);

  useEffect(() => {
    const timer = setTimeout(() => {
      executeSearch();
    }, 250);
    return () => clearTimeout(timer);
  }, [executeSearch]);

  const handleResetFilters = () => {
    setSearchQuery('');
    setStatusFilter('all');
    setCategoryFilter('all');
    setBrandFilter('all');
    setOfficerFilter('all');
    setStartDate('');
    setEndDate('');
  };

  const hasActiveFilters =
    searchQuery !== '' ||
    statusFilter !== 'all' ||
    categoryFilter !== 'all' ||
    brandFilter !== 'all' ||
    officerFilter !== 'all' ||
    startDate !== '' ||
    endDate !== '';

  const handleExportCsv = () => {
    if (inspections.length === 0) return;

    const headers = [
      'Inspection ID',
      'Commodity / Product Name',
      'Category',
      'Brand',
      'Barcode / GTIN',
      'Inspecting Officer',
      'Inspection Date',
      'Compliance Score (%)',
      'Final Status',
    ];

    const rows = inspections.map((i) => [
      `"${i.inspection_id}"`,
      `"${i.commodity_identification?.product_name || i.product?.product_name || 'Packaged Commodity'}"`,
      `"${i.commodity_identification?.category || i.product?.category || 'GENERAL'}"`,
      `"${i.commodity_identification?.brand || i.product?.brand || 'N/A'}"`,
      `"${i.product?.barcode || ''}"`,
      `"${i.inspector_name || 'Inspector'}"`,
      `"${new Date(i.inspection_date).toISOString().split('T')[0]}"`,
      `"${i.compliance_score.toFixed(1)}"`,
      `"${i.status}"`,
    ]);

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `legal_metrology_inspections_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div id="inspection-history-page" className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">Inspection History Ledger</h1>
            {!isAdmin && (
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-semibold">
                Officer Scoped (RLS)
              </span>
            )}
            {isAdmin && (
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-blue-100 text-[#004a99] font-bold">
                Full Directorate Access
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Archived legal metrology compliance records, statutory audits, and rule breach registries.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={inspections.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded shadow-2xs transition-colors disabled:opacity-50"
            title="Export currently filtered inspection records to CSV"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            onClick={executeSearch}
            className="p-2 text-slate-600 hover:bg-slate-100 border border-slate-300 rounded shadow-2xs bg-white"
            title="Refresh records from database"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onStartNewInspection}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#004a99] hover:bg-[#003d80] active:bg-[#002b5c] rounded shadow-xs transition-colors"
          >
            <PlusCircle className="w-4 h-4" />
            <span>+ New Inspection</span>
          </button>
        </div>
      </div>

      {/* Primary & Advanced Filter Bar */}
      <div className="bg-white border border-slate-200 rounded p-4 shadow-xs space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          {/* Main Search input */}
          <div className="sm:col-span-6 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by Inspection ID, Coca-Cola, GTIN barcode, or Officer..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#004a99] focus:border-[#004a99]"
            />
          </div>

          {/* Result Status Filter */}
          <div className="sm:col-span-3">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded text-slate-800 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#004a99]"
            >
              <option value="all">All Statuses (Any)</option>
              <option value="draft">Drafts Only</option>
              <option value="needs_review">Needs Review</option>
              <option value="compliant">Compliant (Passed)</option>
              <option value="potential_non_compliant">Potential Non-Compliant</option>
            </select>
          </div>

          {/* Commodity Category Filter */}
          <div className="sm:col-span-3">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded text-slate-800 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#004a99]"
            >
              <option value="all">All Categories</option>
              <option value="BEVERAGES">Beverages</option>
              <option value="FOOD">Food Products</option>
              <option value="PERSONAL_CARE">Personal Care</option>
              <option value="HOUSEHOLD">Household Goods</option>
              <option value="COSMETICS">Cosmetics</option>
              <option value="ELECTRICAL_CONSUMER_GOODS">Electrical Consumer Goods</option>
              <option value="STATIONERY">Stationery</option>
            </select>
          </div>
        </div>

        {/* Toggle Advanced Filters Button */}
        <div className="flex items-center justify-between pt-1 border-t border-slate-100">
          <button
            type="button"
            onClick={() => setShowAdvancedFilters(!showAdvancedFilters)}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#004a99] hover:underline"
          >
            <Filter className="w-3 h-3" />
            <span>{showAdvancedFilters ? 'Hide Advanced Date & Officer Filters' : 'Show Date & Advanced Filters'}</span>
          </button>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 hover:underline"
            >
              <X className="w-3 h-3" />
              <span>Clear All Filters</span>
            </button>
          )}
        </div>

        {/* Collapsible Advanced Filters */}
        {showAdvancedFilters && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100 animate-fade-in">
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                From Date (Inspection Date)
              </label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded text-slate-800 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#004a99]"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                To Date (Inspection Date)
              </label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded text-slate-800 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#004a99]"
              />
            </div>

            {isAdmin && (
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                  Inspecting Officer (Admin Filter)
                </label>
                <select
                  value={officerFilter}
                  onChange={(e) => setOfficerFilter(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded text-slate-800 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#004a99]"
                >
                  <option value="all">All Assigned Officers</option>
                  <option value="Rajesh Sharma">Rajesh Sharma (Senior Inspector)</option>
                  <option value="Priya Verma">Priya Verma (Legal Metrology Officer)</option>
                  <option value="Amit Kumar">Amit Kumar (Field Officer)</option>
                </select>
              </div>
            )}
          </div>
        )}
      </div>

      {/* History Table */}
      <div className="bg-white border border-slate-200 rounded shadow-xs overflow-hidden">
        {isLoading ? (
          <LoadingSpinner message="Executing multi-criteria compliance query..." />
        ) : inspections.length === 0 ? (
          <div className="p-12 text-center text-slate-500 text-xs">
            No inspection records match the selected search criteria.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-500 font-semibold uppercase text-[10px] tracking-wider border-b border-slate-200">
                <tr>
                  <th scope="col" className="py-3 px-6">Inspection ID</th>
                  <th scope="col" className="py-3 px-6">Product & Commodity</th>
                  <th scope="col" className="py-3 px-6">Category</th>
                  <th scope="col" className="py-3 px-6">Officer</th>
                  <th scope="col" className="py-3 px-6">Date</th>
                  <th scope="col" className="py-3 px-6">Score</th>
                  <th scope="col" className="py-3 px-6">Result</th>
                  <th scope="col" className="py-3 px-6 text-right">Audit Record</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {inspections.map((insp) => (
                  <tr key={insp.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3.5 px-6 font-mono font-bold text-slate-900 whitespace-nowrap text-xs">
                      {insp.inspection_id}
                    </td>
                    <td className="py-3.5 px-6">
                      <div className="font-semibold text-slate-900">
                        {insp.commodity_identification?.product_name || insp.product?.product_name || 'Packaged Commodity'}
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono">
                        GTIN: {insp.product?.barcode || '8901764012297'}
                      </div>
                    </td>
                    <td className="py-3.5 px-6 whitespace-nowrap">
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-bold border border-slate-200">
                        {insp.commodity_identification?.category || insp.product?.category || 'GENERAL'}
                      </span>
                    </td>
                    <td className="py-3.5 px-6 text-slate-600 whitespace-nowrap text-xs">
                      {insp.inspector_name || 'Rajesh Sharma'}
                    </td>
                    <td className="py-3.5 px-6 text-slate-500 whitespace-nowrap text-xs">
                      {new Date(insp.inspection_date).toLocaleDateString('en-IN', {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric'
                      })}
                    </td>
                    <td className="py-3.5 px-6 whitespace-nowrap">
                      <span className="font-mono font-bold text-slate-900">
                        {insp.status === 'draft' ? '—' : `${insp.compliance_score.toFixed(1)}%`}
                      </span>
                    </td>
                    <td className="py-3.5 px-6 whitespace-nowrap">
                      <StatusBadge status={insp.status} size="sm" />
                      <WorkflowBadge inspection={insp} />
                    </td>
                    <td className="py-3.5 px-6 text-right whitespace-nowrap">
                      {!insp.finalized_at && (insp.status === 'draft' || insp.workflow_state) && onResumeInspection ? (
                        <button
                          type="button"
                          onClick={() => onResumeInspection(insp.id)}
                          className="inline-flex items-center gap-1 text-[#004a99] hover:text-[#003d80] font-bold text-xs bg-blue-50 hover:bg-blue-100 px-2.5 py-1 rounded border border-blue-200 transition-colors"
                        >
                          <span>Resume Draft →</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setSelectedInspection(insp)}
                          className="inline-flex items-center gap-1 text-[#004a99] hover:text-[#003d80] font-semibold text-xs hover:underline"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>View Report</span>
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

      {/* Detailed Report Modal */}
      <InspectionDetailModal
        isOpen={Boolean(selectedInspection)}
        onClose={() => setSelectedInspection(null)}
        inspection={selectedInspection}
      />
    </div>
  );
};
