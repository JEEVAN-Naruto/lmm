import React, { useState } from 'react';
import {
  ComplianceEvaluationResult,
  ComplianceSummary,
  CommodityIdentification,
  ExtractedDeclarationField,
  InspectionImage,
  RuleEvaluationResultType,
  LabelExtractionResult,
  OverrideReasonCode,
} from '../../types';
import { LegalMetrologyRulesEngine, toRuleStatus } from '../../services/rulesEngine';
import { REASON_LABELS } from '../../services/reviewPolicy';
import { evidenceSources } from '../../services/cropService';
import { EvidenceCrop } from './EvidenceCrop';

export interface RuleOverride {
  rule_id: string;
  rule_version: string;
  from: RuleEvaluationResultType;
  to: RuleEvaluationResultType;
  reason_code: OverrideReasonCode | 'physical_examination';
  notes: string;
}
import {
  ShieldCheck,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  HelpCircle,
  Slash,
  Search,
  Filter,
  Eye,
  FileCheck2,
  BookOpen,
  Scale,
  RefreshCw,
  Printer,
  ChevronDown,
  ChevronUp,
  MessageSquare,
  Edit3,
  Check,
  Package,
  Layers,
  Info,
  ArrowRight,
  ArrowLeft,
  Download,
  AlertCircle
} from 'lucide-react';

interface ComplianceEvaluationViewProps {
  inspectionId: string;
  evaluationResults: ComplianceEvaluationResult[];
  summary: ComplianceSummary;
  commodity?: CommodityIdentification;
  images: InspectionImage[];
  extraction?: LabelExtractionResult | null;
  onUpdateResults: (results: ComplianceEvaluationResult[], summary: ComplianceSummary, override: RuleOverride) => void;
  onBackToAnalysis: () => void;
  onProceedToReport: () => void;
  onSaveDraft: () => void;
}

export const ComplianceEvaluationView: React.FC<ComplianceEvaluationViewProps> = ({
  inspectionId,
  evaluationResults,
  summary,
  commodity,
  images,
  extraction,
  onUpdateResults,
  onBackToAnalysis,
  onProceedToReport,
  onSaveDraft,
}) => {
  const [results, setResults] = useState<ComplianceEvaluationResult[]>(evaluationResults);
  const [activeSummary, setActiveSummary] = useState<ComplianceSummary>(summary);
  const [statusFilter, setStatusFilter] = useState<RuleEvaluationResultType | 'ALL'>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedImage, setSelectedImage] = useState<InspectionImage | null>(null);

  // Inspector manual override modal state
  const [editingResult, setEditingResult] = useState<ComplianceEvaluationResult | null>(null);
  const [overrideStatus, setOverrideStatus] = useState<RuleEvaluationResultType>('PASS');
  const [overrideNotes, setOverrideNotes] = useState<string>('');
  const [overrideReason, setOverrideReason] = useState<RuleOverride['reason_code'] | ''>('');

  // Expandable card details
  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>({});

  const toggleExpand = (id: string) => {
    setExpandedCards((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const categories = Array.from(new Set(results.map((r) => r.category)));

  const filteredResults = results.filter((r) => {
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      r.rule_id.toLowerCase().includes(q) ||
      r.rule_name.toLowerCase().includes(q) ||
      r.requirement.toLowerCase().includes(q) ||
      (r.evidence_text || '').toLowerCase().includes(q) ||
      (r.reason || '').toLowerCase().includes(q);

    const matchesStatus =
      statusFilter === 'ALL' ||
      r.result === statusFilter ||
      (statusFilter === 'COMPLIANT' && r.result === 'PASS') ||
      (statusFilter === 'PASS' && r.result === 'COMPLIANT') ||
      (statusFilter === 'NON_COMPLIANT' && r.result === 'FAIL') ||
      (statusFilter === 'FAIL' && r.result === 'NON_COMPLIANT');
    const matchesCategory = categoryFilter === 'ALL' || r.category === categoryFilter;

    return matchesSearch && matchesStatus && matchesCategory;
  });

  const handleOpenOverride = (item: ComplianceEvaluationResult) => {
    setEditingResult(item);
    setOverrideStatus(item.result);
    setOverrideNotes(item.inspector_notes || '');
    setOverrideReason('');
  };

  const handleSaveOverride = () => {
    if (!editingResult || !overrideReason || !overrideNotes.trim()) return;

    const updated = results.map((r) => {
      if (r.id === editingResult.id) {
        return {
          ...r,
          result: overrideStatus,
          status: toRuleStatus(overrideStatus),
          applicability_status: overrideStatus === 'EXEMPT' ? ('exempt' as const) : ('applicable' as const),
          is_overridden: true,
          inspector_notes: overrideNotes.trim(),
        };
      }
      return r;
    });

    const newSummary = LegalMetrologyRulesEngine.generateSummary(activeSummary.inspection_id, updated, commodity);

    setResults(updated);
    setActiveSummary(newSummary);
    onUpdateResults(updated, newSummary, {
      rule_id: editingResult.rule_id,
      rule_version: editingResult.rule_version,
      from: editingResult.result,
      to: overrideStatus,
      reason_code: overrideReason,
      notes: overrideNotes.trim(),
    });
    setEditingResult(null);
  };

  const getResultBadge = (res: RuleEvaluationResultType) => {
    switch (res) {
      case 'PASS':
      case 'COMPLIANT':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-300">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            {res === 'COMPLIANT' ? 'COMPLIANT (PASS)' : 'PASS (COMPLIANT)'}
          </span>
        );
      case 'FAIL':
      case 'NON_COMPLIANT':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-bold bg-rose-50 text-rose-700 border border-rose-300">
            <XCircle className="w-3.5 h-3.5 text-rose-600" />
            {res === 'NON_COMPLIANT' ? 'VIOLATION (FAIL)' : 'FAIL (VIOLATION)'}
          </span>
        );
      case 'NOT_OBSERVED':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-bold bg-amber-50 text-amber-800 border border-amber-300">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
            NOT OBSERVED
          </span>
        );
      case 'UNCLEAR':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-bold bg-orange-50 text-orange-800 border border-orange-300">
            <HelpCircle className="w-3.5 h-3.5 text-orange-600" />
            UNCLEAR / PARTIAL
          </span>
        );
      case 'EXEMPT':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-bold bg-slate-100 text-slate-700 border border-slate-300">
            <Slash className="w-3.5 h-3.5 text-slate-500" />
            STATUTORY EXEMPT
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-bold bg-amber-50 text-amber-800 border border-amber-300">
            <HelpCircle className="w-3.5 h-3.5 text-amber-600" />
            OFFICER CHECK NEEDED
          </span>
        );
    }
  };

  const getOverallStatusBanner = () => {
    if (activeSummary.overall_status === 'compliant') {
      return {
        bg: 'bg-emerald-50 border-emerald-300 text-emerald-950',
        icon: <CheckCircle2 className="w-6 h-6 text-emerald-600 flex-shrink-0" />,
        title: 'FULL STATUTORY COMPLIANCE DETERMINED',
        desc: 'All applicable mandatory declarations under the Legal Metrology (Packaged Commodities) Rules, 2011 have been successfully verified on the packaging.',
      };
    }
    if (activeSummary.overall_status === 'potential_non_compliant') {
      return {
        bg: 'bg-rose-50 border-rose-300 text-rose-950',
        icon: <XCircle className="w-6 h-6 text-rose-600 flex-shrink-0" />,
        title: 'LEGAL METROLOGY VIOLATION(S) DETECTED',
        desc: `Packaging failed ${activeSummary.failed} mandatory statutory requirement(s). Actionable under Section 18 / 36 of the Legal Metrology Act, 2009.`,
      };
    }
    return {
      bg: 'bg-amber-50 border-amber-300 text-amber-950',
      icon: <AlertTriangle className="w-6 h-6 text-amber-600 flex-shrink-0" />,
      title: 'INSPECTOR REVIEW REQUIRED (INCOMPLETE / UNCLEAR)',
      desc: `${activeSummary.not_observed} declaration(s) were not observed on captured label images and ${activeSummary.unclear} item(s) are unclear. Physical packaging verification required.`,
    };
  };

  const banner = getOverallStatusBanner();

  return (
    <div id="compliance-evaluation-view" className="space-y-6">
      {/* Top Banner Status */}
      <div className={`p-4 sm:p-5 rounded-lg border shadow-xs ${banner.bg} flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4`}>
        <div className="flex items-start gap-3">
          {banner.icon}
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold tracking-tight">{banner.title}</h2>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-white/80 border border-current font-bold uppercase">
                Deterministic Engine
              </span>
            </div>
            <p className="text-xs mt-1 leading-relaxed opacity-90">{banner.desc}</p>
          </div>
        </div>

        <div className="flex sm:flex-col items-center sm:items-end justify-between w-full sm:w-auto border-t sm:border-t-0 sm:border-l border-current/20 pt-3 sm:pt-0 sm:pl-5 gap-1 flex-shrink-0">
          <span className="text-[11px] uppercase tracking-wider font-semibold opacity-75">Statutory Score</span>
          <div className="text-2xl sm:text-3xl font-black font-mono">
            {activeSummary.total_rules > 0
              ? Math.round((activeSummary.passed / activeSummary.total_rules) * 100)
              : 0}%
          </div>
          <span className="text-[10px] opacity-75">
            {activeSummary.passed} of {activeSummary.total_rules} Rules Met
          </span>
        </div>
      </div>

      {/* Commodity Classification & Context Card */}
      {commodity && (
        <div className="bg-white border border-slate-200 rounded-lg p-4 shadow-xs">
          <div className="flex items-center justify-between pb-3 mb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <Package className="w-4 h-4 text-[#004a99]" />
              <h3 className="font-bold text-slate-900 text-xs uppercase tracking-wider">
                Universal Commodity Identification
              </h3>
            </div>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-blue-50 text-[#004a99] border border-blue-200 font-semibold">
              Category: {commodity.category}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="bg-slate-50 p-2.5 rounded border border-slate-100">
              <span className="text-slate-400 block text-[10px] uppercase font-semibold">Product Name</span>
              <span className="font-semibold text-slate-800 truncate block mt-0.5">{commodity.product_name}</span>
            </div>
            <div className="bg-slate-50 p-2.5 rounded border border-slate-100">
              <span className="text-slate-400 block text-[10px] uppercase font-semibold">Packaging Type</span>
              <span className="font-semibold text-slate-800 capitalize block mt-0.5">{commodity.package_type || 'Rigid Container'}</span>
            </div>
            <div className="bg-slate-50 p-2.5 rounded border border-slate-100">
              <span className="text-slate-400 block text-[10px] uppercase font-semibold">Trade Type</span>
              <span className="font-semibold text-slate-800 block mt-0.5">
                {results.some((r) => r.rule_id === 'LM-PC-R06-IMPORTER') ? 'Imported' : 'Domestic'}
              </span>
            </div>
            <div className="bg-slate-50 p-2.5 rounded border border-slate-100">
              <span className="text-slate-400 block text-[10px] uppercase font-semibold">Quantity Metric Type</span>
              <span className="font-semibold text-slate-800 capitalize block mt-0.5">{commodity.net_quantity_type || 'Volume (mL / L)'}</span>
            </div>
          </div>
        </div>
      )}

      {/* Summary KPI Cards Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'COMPLIANT' ? 'ALL' : 'COMPLIANT')}
          className={`p-3 rounded-lg border text-left transition-all ${
            statusFilter === 'COMPLIANT'
              ? 'bg-emerald-50 border-emerald-400 ring-2 ring-emerald-400'
              : 'bg-white border-slate-200 hover:border-emerald-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-emerald-800 uppercase tracking-wider">Compliant</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1 font-mono">{activeSummary.passed}</div>
          <span className="text-[10px] text-slate-500">Passed mandatory rules</span>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'NON_COMPLIANT' ? 'ALL' : 'NON_COMPLIANT')}
          className={`p-3 rounded-lg border text-left transition-all ${
            statusFilter === 'NON_COMPLIANT'
              ? 'bg-rose-50 border-rose-400 ring-2 ring-rose-400'
              : 'bg-white border-slate-200 hover:border-rose-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-rose-800 uppercase tracking-wider">Violations</span>
            <XCircle className="w-4 h-4 text-rose-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1 font-mono">{activeSummary.failed}</div>
          <span className="text-[10px] text-slate-500">Statutory breaches</span>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'NOT_OBSERVED' ? 'ALL' : 'NOT_OBSERVED')}
          className={`p-3 rounded-lg border text-left transition-all ${
            statusFilter === 'NOT_OBSERVED'
              ? 'bg-amber-50 border-amber-400 ring-2 ring-amber-400'
              : 'bg-white border-slate-200 hover:border-amber-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-amber-800 uppercase tracking-wider">Not Observed</span>
            <AlertTriangle className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1 font-mono">{activeSummary.not_observed}</div>
          <span className="text-[10px] text-slate-500">Missing from photos</span>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'UNCLEAR' ? 'ALL' : 'UNCLEAR')}
          className={`p-3 rounded-lg border text-left transition-all ${
            statusFilter === 'UNCLEAR'
              ? 'bg-orange-50 border-orange-400 ring-2 ring-orange-400'
              : 'bg-white border-slate-200 hover:border-orange-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-orange-800 uppercase tracking-wider">Unclear</span>
            <HelpCircle className="w-4 h-4 text-orange-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1 font-mono">{activeSummary.unclear}</div>
          <span className="text-[10px] text-slate-500">Requires review</span>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'EXEMPT' ? 'ALL' : 'EXEMPT')}
          className={`p-3 rounded-lg border text-left transition-all ${
            statusFilter === 'EXEMPT'
              ? 'bg-slate-100 border-slate-400 ring-2 ring-slate-400'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-700 uppercase tracking-wider">Exemptions</span>
            <Slash className="w-4 h-4 text-slate-500" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1 font-mono">{activeSummary.exempt}</div>
          <span className="text-[10px] text-slate-500">Legal exemptions</span>
        </button>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 shadow-xs">
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-6 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by rule, requirement, quotation, or finding..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#004a99] focus:border-[#004a99]"
            />
          </div>

          <div className="sm:col-span-3">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded text-slate-800 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#004a99]"
            >
              <option value="ALL">All Rule Categories</option>
              {categories.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-3">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded text-slate-800 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#004a99]"
            >
              <option value="ALL">All Evaluation Statuses</option>
              <option value="COMPLIANT">Compliant Only</option>
              <option value="NON_COMPLIANT">Violations (Non-Compliant)</option>
              <option value="NOT_OBSERVED">Not Observed</option>
              <option value="UNCLEAR">Unclear</option>
              <option value="EXEMPT">Exempt</option>
            </select>
          </div>
        </div>
      </div>

      {/* Rules Evaluation List */}
      <div className="space-y-3">
        {filteredResults.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-lg p-12 text-center text-slate-500 text-xs">
            <Scale className="w-8 h-8 mx-auto text-slate-300 mb-2" />
            <p className="font-semibold text-slate-700">No rule evaluations match your filters.</p>
            <p className="text-slate-400 mt-1">Try resetting the status filter or search keyword.</p>
          </div>
        ) : (
          filteredResults.map((item) => {
            const isExpanded = Boolean(expandedCards[item.id]);

            return (
              <div
                key={item.id}
                className={`bg-white border rounded-lg transition-all shadow-2xs overflow-hidden ${
                  item.result === 'NON_COMPLIANT' || item.result === 'FAIL'
                    ? 'border-rose-300 bg-rose-50/20'
                    : item.result === 'COMPLIANT' || item.result === 'PASS'
                    ? 'border-slate-200 hover:border-slate-300'
                    : 'border-amber-200 bg-amber-50/10'
                }`}
              >
                {/* Header Strip */}
                <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white">
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5">
                      <span className="font-mono text-xs font-bold text-slate-800 bg-slate-100 border border-slate-200 px-2 py-1 rounded">
                        {item.rule_id}
                      </span>
                    </div>

                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="font-bold text-slate-900 text-xs">{item.rule_name}</h4>
                        <span className="text-[10px] text-slate-500 font-mono">v{item.rule_version}{item.rulepack_id ? ` · ${item.rulepack_id}` : ''}</span>
                        {item.is_overridden && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-100 text-blue-800">
                            Officer Adjusted
                          </span>
                        )}
                      </div>
                      <p className="text-slate-600 text-xs mt-0.5">{item.requirement}</p>
                      <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-400">
                        <BookOpen className="w-3 h-3 text-[#004a99]" />
                        <span>{item.source_document} {item.source_section ? `(${item.source_section})` : ''}</span>
                        <span>•</span>
                        <span className="font-medium text-slate-600">{item.category}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-end sm:self-center flex-shrink-0">
                    {getResultBadge(item.result)}
                    <button
                      type="button"
                      onClick={() => handleOpenOverride(item)}
                      title="Adjust status or add inspector observation notes"
                      className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded border border-slate-200"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleExpand(item.id)}
                      className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded border border-slate-200"
                    >
                      {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                {/* Body Details (Expanded or quick view) */}
                <div className="px-4 pb-4 pt-2 border-t border-slate-100 bg-slate-50/50 space-y-2.5 text-xs">
                  {/* Empirical Value vs Statutory Finding */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                    <div className="sm:col-span-5 bg-white p-3 rounded border border-slate-200 space-y-1">
                      <span className="text-[10px] font-bold uppercase text-slate-400 tracking-wider">
                        Empirical Packaging Observation
                      </span>
                      <div className="font-mono text-slate-900 font-semibold">
                        {item.evidence_value !== null ? (
                          String(item.evidence_value)
                        ) : (
                          <em className="text-slate-400 font-sans font-normal">Not detected on package images</em>
                        )}
                      </div>
                      {item.evidence_text && (
                        <p className="text-[11px] text-slate-500 italic mt-1 bg-slate-50 p-1.5 rounded border border-slate-100">
                          &ldquo;{item.evidence_text}&rdquo;
                        </p>
                      )}
                    </div>

                    <div className="sm:col-span-7 bg-white p-3 rounded border border-slate-200 space-y-1">
                      <span className="text-[10px] font-bold uppercase text-slate-400 tracking-wider">
                        Statutory Rules Engine Finding
                      </span>
                      <p className="text-slate-800 font-medium leading-relaxed">{item.reason}</p>
                      {item.inspector_notes && (
                        <div className="mt-2 p-2 bg-blue-50 border border-blue-200 rounded text-blue-900 text-[11px]">
                          <strong className="block font-semibold">Inspector Field Observation:</strong>
                          {item.inspector_notes}
                        </div>
                      )}
                    </div>
                  </div>
                  {item.source_image_id && (isExpanded || item.status === 'fail') && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <EvidenceCrop
                        label="Original"
                        source={evidenceSources(item, images, extraction?.image_processing).original}
                        emptyText="No photo linked"
                      />
                      <EvidenceCrop
                        label="Enhanced"
                        source={evidenceSources(item, images, extraction?.image_processing).enhanced}
                        emptyText="Not needed: the original was clear"
                      />
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Inspector Manual Override Modal */}
      {editingResult && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white rounded-lg shadow-xl max-w-lg w-full p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">
                  Inspector Review & Statutory Override: {editingResult.rule_id}
                </h3>
                <p className="text-slate-500 text-[11px]">{editingResult.rule_name}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingResult(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Determined Legal Status:
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(['PASS', 'FAIL', 'NOT_OBSERVED', 'UNCLEAR', 'EXEMPT', 'MANUAL_REVIEW'] as RuleEvaluationResultType[]).map(
                    (st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setOverrideStatus(st)}
                        className={`p-2 rounded border text-left font-semibold text-xs transition-all ${
                          overrideStatus === st
                            ? 'bg-[#004a99] text-white border-[#004a99]'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {st}
                      </button>
                    )
                  )}
                </div>
              </div>

              <div>
                <label htmlFor="override-reason" className="block font-semibold text-slate-700 mb-1">
                  Reason (required):
                </label>
                <select
                  id="override-reason"
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value as RuleOverride['reason_code'])}
                  className="w-full p-2 bg-white border border-slate-300 rounded text-slate-900"
                >
                  <option value="">Choose a reason</option>
                  <option value="physical_examination">Physical examination of the pack</option>
                  {Object.entries(REASON_LABELS).map(([k, l]) => (
                    <option key={k} value={k}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Inspector Statutory Justification / Field Observations (required):
                </label>
                <textarea
                  value={overrideNotes}
                  onChange={(e) => setOverrideNotes(e.target.value)}
                  placeholder="Record physical inspection remarks, verified statutory exemption clauses, or physical package measurements..."
                  rows={3}
                  className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded text-slate-900 text-xs focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#004a99]"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setEditingResult(null)}
                className="px-3 py-1.5 font-semibold text-slate-600 hover:bg-slate-100 rounded border border-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveOverride}
                disabled={!overrideReason || !overrideNotes.trim()}
                className="px-4 py-1.5 font-semibold text-white bg-[#004a99] hover:bg-[#003d80] disabled:bg-slate-400 disabled:cursor-not-allowed rounded shadow-xs"
              >
                Save Statutory Finding
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Navigation Buttons */}
      <div className="flex items-center justify-between pt-4 border-t border-slate-200">
        <button
          type="button"
          onClick={onBackToAnalysis}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded shadow-2xs"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Visual Declarations</span>
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onSaveDraft}
            className="px-3 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded shadow-2xs"
          >
            Save Evaluation Draft
          </button>
          <button
            type="button"
            onClick={onProceedToReport}
            className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-[#004a99] hover:bg-[#003d80] active:bg-[#002b5c] rounded shadow-xs"
          >
            <span>Generate Official Audit Report</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
