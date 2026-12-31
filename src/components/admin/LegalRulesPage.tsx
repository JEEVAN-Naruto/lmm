import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { dataService } from '../../services/dataService';
import {
  LegalRule,
  RuleExemption,
  RuleApplicability,
  CommodityCategory,
  RuleValidationType,
  RuleVerificationStatus,
} from '../../types';
import { LoadingSpinner } from '../common/LoadingSpinner';
import { AccessRestricted } from '../common/AccessRestricted';
import {
  Scale,
  Search,
  CheckCircle,
  XCircle,
  BookOpen,
  AlertCircle,
  Plus,
  Edit2,
  Trash2,
  History,
  ShieldCheck,
  Filter,
  ArrowRight,
  Layers,
  FileText,
  Sliders,
  Sparkles,
  ExternalLink,
  ChevronRight,
  Calendar,
  Tag,
  HelpCircle,
} from 'lucide-react';

interface LegalRulesPageProps {
  onBackToDashboard: () => void;
}

type TabType = 'rules' | 'exemptions' | 'applicability' | 'categories';

export const LegalRulesPage: React.FC<LegalRulesPageProps> = ({ onBackToDashboard }) => {
  const { isAdmin, user } = useAuth();

  // Active Tab
  const [activeTab, setActiveTab] = useState<TabType>('rules');

  // Core Data
  const [rules, setRules] = useState<LegalRule[]>([]);
  const [exemptions, setExemptions] = useState<RuleExemption[]>([]);
  const [applicabilities, setApplicabilities] = useState<RuleApplicability[]>([]);
  const [categories, setCategories] = useState<CommodityCategory[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Filters & Search
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'superseded' | 'disabled'>('all');

  // Modals
  const [isNewRuleModalOpen, setIsNewRuleModalOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<LegalRule | null>(null);
  const [amendTargetRule, setAmendTargetRule] = useState<LegalRule | null>(null);
  const [viewHistoryRuleId, setViewHistoryRuleId] = useState<string | null>(null);

  const [isExemptionModalOpen, setIsExemptionModalOpen] = useState(false);
  const [editingExemption, setEditingExemption] = useState<RuleExemption | null>(null);

  const [isApplicabilityModalOpen, setIsApplicabilityModalOpen] = useState(false);
  const [editingApplicability, setEditingApplicability] = useState<RuleApplicability | null>(null);

  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<CommodityCategory | null>(null);

  // Notification Toast
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 4000);
  };

  const loadAllData = async () => {
    setIsLoading(true);
    try {
      const [r, ex, ap, cat] = await Promise.all([
        dataService.getLegalRules(),
        dataService.getRuleExemptions(),
        dataService.getRuleApplicabilities(),
        dataService.getCommodityCategories(),
      ]);
      setRules(r);
      setExemptions(ex);
      setApplicabilities(ap);
      setCategories(cat);
    } catch (err) {
      console.error('Failed to load rules data:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadAllData();
  }, []);

  if (!isAdmin) {
    return <AccessRestricted onBackToDashboard={onBackToDashboard} />;
  }

  // Handle Rule Toggle
  const handleToggleRule = async (ruleId: string, currentActive: boolean) => {
    const updated = await dataService.toggleLegalRule(ruleId, !currentActive);
    if (updated) {
      setRules(prev => prev.map(r => r.id === ruleId ? { ...r, active: !currentActive } : r));
      showToast(`Rule ${updated.rule_id} ${!currentActive ? 'activated for enforcement' : 'disabled'}.`);
    }
  };

  // Handle Rule Delete
  const handleDeleteRule = async (ruleId: string, ruleName: string) => {
    if (!window.confirm(`Are you sure you want to permanently delete rule "${ruleName}" (${ruleId})? This action cannot be undone.`)) {
      return;
    }
    const success = await dataService.deleteLegalRule(ruleId);
    if (success) {
      setRules(prev => prev.filter(r => r.id !== ruleId));
      showToast(`Rule ${ruleId} deleted successfully.`);
    }
  };

  // Filtered Rules
  const distinctCategories = Array.from(new Set(rules.map(r => r.category))).filter(Boolean);

  const filteredRules = rules.filter(r => {
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      r.rule_id.toLowerCase().includes(q) ||
      r.rule_name.toLowerCase().includes(q) ||
      r.requirement.toLowerCase().includes(q) ||
      r.source_document.toLowerCase().includes(q) ||
      (r.amendment_reference && r.amendment_reference.toLowerCase().includes(q));

    const matchesCat = categoryFilter === 'all' || r.category === categoryFilter;

    let matchesStatus = true;
    if (statusFilter === 'active') matchesStatus = r.active && r.verification_status !== 'superseded';
    if (statusFilter === 'superseded') matchesStatus = r.verification_status === 'superseded';
    if (statusFilter === 'disabled') matchesStatus = !r.active;

    return matchesSearch && matchesCat && matchesStatus;
  });

  return (
    <div id="legal-rules-page" className="space-y-6">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-5 right-5 z-50 bg-slate-900 text-white px-4 py-3 rounded-lg shadow-xl text-xs font-semibold flex items-center gap-2 border border-slate-700 animate-in fade-in slide-in-from-bottom-2">
          <CheckCircle className="w-4 h-4 text-emerald-400 flex-shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2.5 mb-1">
            <div className="w-8 h-8 rounded bg-[#004a99] text-white flex items-center justify-center font-bold">
              <Scale className="w-4 h-4" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900 tracking-tight">
                Legal Metrology Rules Engine & Standards Authority
              </h1>
              <div className="flex items-center gap-2 mt-0.5">
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-blue-100 text-[#004a99] font-bold uppercase">
                  Administrator Console
                </span>
                <span className="text-xs text-slate-500">
                  Legal Metrology Act, 2009 & Packaged Commodities Rules, 2011 (as amended)
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Global Action depending on tab */}
        <div className="flex items-center gap-2">
          {activeTab === 'rules' && (
            <button
              type="button"
              onClick={() => {
                setEditingRule(null);
                setIsNewRuleModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#004a99] hover:bg-[#003d80] text-white text-xs font-bold rounded shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span>Define New Legal Rule</span>
            </button>
          )}

          {activeTab === 'exemptions' && (
            <button
              type="button"
              onClick={() => {
                setEditingExemption(null);
                setIsExemptionModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#004a99] hover:bg-[#003d80] text-white text-xs font-bold rounded shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span>Add Statutory Exemption</span>
            </button>
          )}

          {activeTab === 'applicability' && (
            <button
              type="button"
              onClick={() => {
                setEditingApplicability(null);
                setIsApplicabilityModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#004a99] hover:bg-[#003d80] text-white text-xs font-bold rounded shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span>Add Applicability Mapping</span>
            </button>
          )}

          {activeTab === 'categories' && (
            <button
              type="button"
              onClick={() => {
                setEditingCategory(null);
                setIsCategoryModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#004a99] hover:bg-[#003d80] text-white text-xs font-bold rounded shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span>Register Commodity Category</span>
            </button>
          )}
        </div>
      </div>

      {/* Architecture Disclaimer */}
      <div className="p-4 bg-slate-50 border border-slate-200 rounded text-xs text-slate-700 flex items-start gap-3">
        <BookOpen className="w-4 h-4 text-[#004a99] flex-shrink-0 mt-0.5" />
        <div className="space-y-1">
          <strong className="text-slate-900 font-semibold block">
            DETERMINISTIC STATUTORY AUTHORITY & VERSION IMMUTABILITY
          </strong>
          <p className="text-slate-600 leading-relaxed text-[11px]">
            The AI Vision pipeline extract declarations empirically from label packaging. This deterministic Rules Engine evaluates statutory compliance against verified, active legal rules. Historical rules are preserved with versioning and amendment gazette references to guarantee retroactive legal validity for past audits.
          </p>
        </div>
      </div>

      {/* Tab Navigation */}
      <div className="flex border-b border-slate-200 bg-white px-2 pt-2 rounded-t">
        <button
          type="button"
          onClick={() => setActiveTab('rules')}
          className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 transition-colors ${
            activeTab === 'rules'
              ? 'border-[#004a99] text-[#004a99]'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Scale className="w-4 h-4" />
          <span>Legal Metrology Rules ({rules.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('exemptions')}
          className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 transition-colors ${
            activeTab === 'exemptions'
              ? 'border-[#004a99] text-[#004a99]'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <ShieldCheck className="w-4 h-4" />
          <span>Statutory Exemptions (Rule 26) ({exemptions.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('applicability')}
          className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 transition-colors ${
            activeTab === 'applicability'
              ? 'border-[#004a99] text-[#004a99]'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Sliders className="w-4 h-4" />
          <span>Category & Packaging Applicability ({applicabilities.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('categories')}
          className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 transition-colors ${
            activeTab === 'categories'
              ? 'border-[#004a99] text-[#004a99]'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Layers className="w-4 h-4" />
          <span>Commodity Categories ({categories.length})</span>
        </button>
      </div>

      {/* ========================================================================= */}
      {/* TAB 1: LEGAL METROLOGY RULES */}
      {/* ========================================================================= */}
      {activeTab === 'rules' && (
        <div className="space-y-4">
          {/* Filter Bar */}
          <div className="bg-white border border-slate-200 rounded p-4 shadow-xs">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-6 relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search Rule ID (e.g. LM-PC-R06-MRP), requirement, or amendment reference..."
                  className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#004a99]"
                />
              </div>

              <div className="sm:col-span-3">
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded text-slate-800 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#004a99]"
                >
                  <option value="all">All Legal Categories</option>
                  {distinctCategories.map((c, idx) => (
                    <option key={idx} value={c}>{c}</option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-3">
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as any)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded text-slate-800 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#004a99]"
                >
                  <option value="all">All Statuses (Active & Superseded)</option>
                  <option value="active">Active Enforcing Rules</option>
                  <option value="superseded">Superseded / Historical Versions</option>
                  <option value="disabled">Disabled Rules</option>
                </select>
              </div>
            </div>
          </div>

          {/* Rules Table */}
          <div className="bg-white border border-slate-200 rounded shadow-xs overflow-hidden">
            {isLoading ? (
              <LoadingSpinner message="Retrieving statutory legal rules..." />
            ) : filteredRules.length === 0 ? (
              <div className="p-12 text-center text-slate-500 text-xs">
                No legal metrology rules match your criteria.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 font-semibold uppercase text-[10px] tracking-wider border-b border-slate-200">
                    <tr>
                      <th scope="col" className="py-3 px-4">Rule Identifier</th>
                      <th scope="col" className="py-3 px-4">Statutory Requirement & Scope</th>
                      <th scope="col" className="py-3 px-4">Legal Category</th>
                      <th scope="col" className="py-3 px-4">Validation Engine</th>
                      <th scope="col" className="py-3 px-4">Version & Amendment</th>
                      <th scope="col" className="py-3 px-4 text-center">Status</th>
                      <th scope="col" className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {filteredRules.map((rule) => {
                      const isSuperseded = rule.verification_status === 'superseded';

                      return (
                        <tr
                          key={rule.id}
                          className={`hover:bg-slate-50 transition-colors ${
                            isSuperseded ? 'bg-slate-50/50 opacity-75' : ''
                          }`}
                        >
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <div className="font-mono font-bold text-slate-900 flex items-center gap-1.5">
                              <span>{rule.rule_id}</span>
                            </div>
                            <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                              Priority: {rule.priority || 50}
                            </div>
                          </td>

                          <td className="py-3.5 px-4 max-w-sm">
                            <div className="font-semibold text-slate-900 leading-snug">{rule.rule_name}</div>
                            <p className="text-slate-500 text-[11px] mt-0.5 leading-relaxed line-clamp-2">
                              {rule.requirement}
                            </p>
                            <div className="mt-1 text-[10px] text-slate-400">
                              <span className="font-semibold text-slate-600">{rule.source_document}</span> • {rule.source_section}
                            </div>
                          </td>

                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700 font-medium text-[10px]">
                              {rule.category}
                            </span>
                            <div className="text-[10px] text-slate-400 mt-1">
                              Applies: <span className="font-mono">{rule.applicability_condition}</span>
                            </div>
                          </td>

                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <span className="font-mono text-[11px] font-bold text-[#004a99] bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                              {rule.validation_type}
                            </span>
                            {rule.validation_expression && (
                              <div className="text-[10px] font-mono text-slate-400 truncate max-w-[140px] mt-1" title={rule.validation_expression}>
                                {rule.validation_expression}
                              </div>
                            )}
                          </td>

                          <td className="py-3.5 px-4 whitespace-nowrap text-[11px]">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono font-bold text-slate-800">v{rule.version}</span>
                              {rule.effective_from && (
                                <span className="text-[10px] text-slate-400">
                                  eff. {rule.effective_from}
                                </span>
                              )}
                            </div>
                            {rule.amendment_reference && (
                              <div className="text-[10px] text-slate-500 truncate max-w-[150px] mt-0.5" title={rule.amendment_reference}>
                                {rule.amendment_reference}
                              </div>
                            )}
                            {rule.effective_to && (
                              <div className="text-[10px] text-amber-700 font-medium">
                                Expired: {rule.effective_to}
                              </div>
                            )}
                          </td>

                          <td className="py-3.5 px-4 text-center whitespace-nowrap">
                            {isSuperseded ? (
                              <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-bold text-[10px] uppercase font-mono">
                                Superseded
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleToggleRule(rule.id, rule.active)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold border transition-colors ${
                                  rule.active
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                                    : 'bg-slate-100 text-slate-500 border-slate-300 hover:bg-slate-200'
                                }`}
                              >
                                {rule.active ? (
                                  <>
                                    <CheckCircle className="w-3 h-3 text-emerald-600" />
                                    <span>Active</span>
                                  </>
                                ) : (
                                  <>
                                    <XCircle className="w-3 h-3 text-slate-400" />
                                    <span>Disabled</span>
                                  </>
                                )}
                              </button>
                            )}
                          </td>

                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            <div className="flex items-center justify-end gap-1.5">
                              {/* Amend Version Button */}
                              <button
                                type="button"
                                onClick={() => setAmendTargetRule(rule)}
                                className="p-1.5 text-[#004a99] hover:bg-blue-50 rounded border border-blue-200 text-[11px] font-semibold flex items-center gap-1"
                                title="Create new amended version (statutory versioning)"
                              >
                                <History className="w-3.5 h-3.5" />
                                <span>Amend</span>
                              </button>

                              {/* Edit Rule */}
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingRule(rule);
                                  setIsNewRuleModalOpen(true);
                                }}
                                className="p-1.5 text-slate-600 hover:bg-slate-100 rounded border border-slate-200"
                                title="Edit rule metadata"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>

                              {/* Delete Rule */}
                              <button
                                type="button"
                                onClick={() => handleDeleteRule(rule.id, rule.rule_name)}
                                className="p-1.5 text-rose-600 hover:bg-rose-50 rounded border border-rose-200"
                                title="Delete rule"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: STATUTORY EXEMPTIONS (RULE 26) */}
      {/* ========================================================================= */}
      {activeTab === 'exemptions' && (
        <div className="space-y-4">
          <div className="p-4 bg-white border border-slate-200 rounded shadow-xs">
            <h3 className="font-bold text-sm text-slate-900 mb-1">
              Statutory Exemptions (Rule 26 & Special Provisions)
            </h3>
            <p className="text-xs text-slate-500">
              Under Rule 26 of the Legal Metrology (Packaged Commodities) Rules, 2011, certain commodities (e.g. packages &le; 10g/10mL, institutional non-retail sales, bulk agriculture &gt; 50kg) are exempted from specific mandatory declarations.
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded shadow-xs overflow-hidden">
            {exemptions.length === 0 ? (
              <div className="p-12 text-center text-slate-500 text-xs">
                No statutory exemptions defined yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 font-semibold uppercase text-[10px] tracking-wider border-b border-slate-200">
                    <tr>
                      <th scope="col" className="py-3 px-4">Governing Rule ID</th>
                      <th scope="col" className="py-3 px-4">Exemption Condition Code</th>
                      <th scope="col" className="py-3 px-4">Statutory Description & Ground</th>
                      <th scope="col" className="py-3 px-4">Statutory Source</th>
                      <th scope="col" className="py-3 px-4 text-center">Status</th>
                      <th scope="col" className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {exemptions.map((ex) => (
                      <tr key={ex.id} className="hover:bg-slate-50">
                        <td className="py-3.5 px-4 font-mono font-bold text-slate-900 whitespace-nowrap">
                          {ex.rule_id}
                        </td>
                        <td className="py-3.5 px-4 font-mono text-[11px] text-[#004a99]">
                          {ex.condition}
                        </td>
                        <td className="py-3.5 px-4 max-w-md">
                          <p className="text-slate-800 text-xs leading-relaxed">{ex.description}</p>
                        </td>
                        <td className="py-3.5 px-4 text-slate-500 text-[11px] whitespace-nowrap">
                          <div>{ex.source_document}</div>
                          <div className="text-[10px] text-slate-400">{ex.source_section}</div>
                        </td>
                        <td className="py-3.5 px-4 text-center whitespace-nowrap">
                          <button
                            type="button"
                            onClick={async () => {
                              const updated = await dataService.updateRuleExemption(ex.id, { active: !ex.active });
                              if (updated) {
                                setExemptions(prev => prev.map(e => e.id === ex.id ? updated : e));
                                showToast(`Exemption ${ex.condition} updated.`);
                              }
                            }}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold border ${
                              ex.active
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                : 'bg-slate-100 text-slate-500 border-slate-300'
                            }`}
                          >
                            {ex.active ? 'Active' : 'Disabled'}
                          </button>
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingExemption(ex);
                                setIsExemptionModalOpen(true);
                              }}
                              className="p-1.5 text-slate-600 hover:bg-slate-100 rounded border border-slate-200"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                if (window.confirm(`Delete exemption ${ex.condition}?`)) {
                                  await dataService.deleteRuleExemption(ex.id);
                                  setExemptions(prev => prev.filter(e => e.id !== ex.id));
                                  showToast('Exemption deleted.');
                                }
                              }}
                              className="p-1.5 text-rose-600 hover:bg-rose-50 rounded border border-rose-200"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 3: CATEGORY & PACKAGING APPLICABILITY */}
      {/* ========================================================================= */}
      {activeTab === 'applicability' && (
        <div className="space-y-4">
          <div className="p-4 bg-white border border-slate-200 rounded shadow-xs">
            <h3 className="font-bold text-sm text-slate-900 mb-1">
              Category & Packaging Applicability Rules
            </h3>
            <p className="text-xs text-slate-500">
              Determines which statutory rules are applied or waived depending on commodity category (e.g. Beverages, Food, Electronics, Cosmetics) or packaging type.
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded shadow-xs overflow-hidden">
            {applicabilities.length === 0 ? (
              <div className="p-12 text-center text-slate-500 text-xs">
                No applicability mappings defined yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 font-semibold uppercase text-[10px] tracking-wider border-b border-slate-200">
                    <tr>
                      <th scope="col" className="py-3 px-4">Governing Rule ID</th>
                      <th scope="col" className="py-3 px-4">Condition Type</th>
                      <th scope="col" className="py-3 px-4">Target Condition Value</th>
                      <th scope="col" className="py-3 px-4">Category Code Scope</th>
                      <th scope="col" className="py-3 px-4 text-center">Priority</th>
                      <th scope="col" className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {applicabilities.map((app) => (
                      <tr key={app.id} className="hover:bg-slate-50">
                        <td className="py-3.5 px-4 font-mono font-bold text-slate-900 whitespace-nowrap">
                          {app.rule_id}
                        </td>
                        <td className="py-3.5 px-4 font-mono text-[11px] text-[#004a99]">
                          {app.condition_type}
                        </td>
                        <td className="py-3.5 px-4 font-medium text-slate-800">
                          {app.condition_value}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700 font-mono text-[10px]">
                            {app.category_code || 'ALL'}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-center font-mono font-semibold">
                          {app.priority || 50}
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingApplicability(app);
                                setIsApplicabilityModalOpen(true);
                              }}
                              className="p-1.5 text-slate-600 hover:bg-slate-100 rounded border border-slate-200"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                if (window.confirm(`Delete applicability mapping for ${app.rule_id}?`)) {
                                  await dataService.deleteRuleApplicability(app.id);
                                  setApplicabilities(prev => prev.filter(a => a.id !== app.id));
                                  showToast('Applicability rule deleted.');
                                }
                              }}
                              className="p-1.5 text-rose-600 hover:bg-rose-50 rounded border border-rose-200"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 4: UNIVERSAL COMMODITY CATEGORIES */}
      {/* ========================================================================= */}
      {activeTab === 'categories' && (
        <div className="space-y-4">
          <div className="p-4 bg-white border border-slate-200 rounded shadow-xs">
            <h3 className="font-bold text-sm text-slate-900 mb-1">
              Registered Commodity Categories
            </h3>
            <p className="text-xs text-slate-500">
              Universal classification system for packaged commodities to dynamically configure statutory inspection requirements.
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded shadow-xs overflow-hidden">
            {categories.length === 0 ? (
              <div className="p-12 text-center text-slate-500 text-xs">
                No commodity categories defined.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 font-semibold uppercase text-[10px] tracking-wider border-b border-slate-200">
                    <tr>
                      <th scope="col" className="py-3 px-4">Category Code</th>
                      <th scope="col" className="py-3 px-4">Display Name</th>
                      <th scope="col" className="py-3 px-4">Description & Example Commodities</th>
                      <th scope="col" className="py-3 px-4 text-center">Active Status</th>
                      <th scope="col" className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {categories.map((cat) => (
                      <tr key={cat.id} className="hover:bg-slate-50">
                        <td className="py-3.5 px-4 font-mono font-bold text-slate-900 whitespace-nowrap">
                          {cat.code}
                        </td>
                        <td className="py-3.5 px-4 font-semibold text-slate-900 whitespace-nowrap">
                          {cat.name}
                        </td>
                        <td className="py-3.5 px-4 max-w-md text-slate-600">
                          {cat.description}
                        </td>
                        <td className="py-3.5 px-4 text-center whitespace-nowrap">
                          <button
                            type="button"
                            onClick={async () => {
                              const updated = await dataService.updateCommodityCategory(cat.id, { active: !cat.active });
                              if (updated) {
                                setCategories(prev => prev.map(c => c.id === cat.id ? updated : c));
                                showToast(`Category ${cat.name} updated.`);
                              }
                            }}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold border ${
                              cat.active
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                : 'bg-slate-100 text-slate-500 border-slate-300'
                            }`}
                          >
                            {cat.active ? 'Active' : 'Disabled'}
                          </button>
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCategory(cat);
                                setIsCategoryModalOpen(true);
                              }}
                              className="p-1.5 text-slate-600 hover:bg-slate-100 rounded border border-slate-200"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                if (window.confirm(`Delete commodity category ${cat.name}?`)) {
                                  await dataService.deleteCommodityCategory(cat.id);
                                  setCategories(prev => prev.filter(c => c.id !== cat.id));
                                  showToast('Category deleted.');
                                }
                              }}
                              className="p-1.5 text-rose-600 hover:bg-rose-50 rounded border border-rose-200"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 1: CREATE / EDIT LEGAL METROLOGY RULE */}
      {/* ========================================================================= */}
      {isNewRuleModalOpen && (
        <RuleFormModal
          rule={editingRule}
          categories={distinctCategories}
          onClose={() => setIsNewRuleModalOpen(false)}
          onSave={async (savedRule) => {
            if (editingRule) {
              const res = await dataService.updateLegalRule(editingRule.id, savedRule);
              if (res) {
                setRules(prev => prev.map(r => r.id === res.id ? res : r));
                showToast(`Rule ${res.rule_id} updated successfully.`);
              }
            } else {
              const res = await dataService.createLegalRule(savedRule as any);
              setRules(prev => [res, ...prev]);
              showToast(`New rule ${res.rule_id} registered successfully.`);
            }
            setIsNewRuleModalOpen(false);
          }}
        />
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: AMEND RULE VERSION (STATUTORY VERSIONING) */}
      {/* ========================================================================= */}
      {amendTargetRule && (
        <AmendRuleVersionModal
          rule={amendTargetRule}
          onClose={() => setAmendTargetRule(null)}
          onAmendSuccess={(newRule, supersededRule) => {
            setRules(prev => {
              const filtered = prev.filter(r => r.id !== supersededRule?.id);
              const list = supersededRule ? [supersededRule, ...filtered] : filtered;
              return [newRule, ...list];
            });
            showToast(`Statutory amendment created: version ${newRule.version} activated, v${amendTargetRule.version} archived as superseded.`);
            setAmendTargetRule(null);
          }}
        />
      )}

      {/* ========================================================================= */}
      {/* MODAL 3: ADD / EDIT EXEMPTION */}
      {/* ========================================================================= */}
      {isExemptionModalOpen && (
        <ExemptionFormModal
          exemption={editingExemption}
          rules={rules}
          onClose={() => setIsExemptionModalOpen(false)}
          onSave={async (data) => {
            if (editingExemption) {
              const res = await dataService.updateRuleExemption(editingExemption.id, data);
              if (res) {
                setExemptions(prev => prev.map(e => e.id === res.id ? res : e));
                showToast('Exemption updated.');
              }
            } else {
              const res = await dataService.createRuleExemption(data as any);
              setExemptions(prev => [res, ...prev]);
              showToast('New statutory exemption defined.');
            }
            setIsExemptionModalOpen(false);
          }}
        />
      )}

      {/* ========================================================================= */}
      {/* MODAL 4: ADD / EDIT APPLICABILITY */}
      {/* ========================================================================= */}
      {isApplicabilityModalOpen && (
        <ApplicabilityFormModal
          applicability={editingApplicability}
          rules={rules}
          categories={categories}
          onClose={() => setIsApplicabilityModalOpen(false)}
          onSave={async (data) => {
            if (editingApplicability) {
              const res = await dataService.updateRuleApplicability(editingApplicability.id, data);
              if (res) {
                setApplicabilities(prev => prev.map(a => a.id === res.id ? res : a));
                showToast('Applicability rule updated.');
              }
            } else {
              const res = await dataService.createRuleApplicability(data as any);
              setApplicabilities(prev => [res, ...prev]);
              showToast('New applicability rule mapped.');
            }
            setIsApplicabilityModalOpen(false);
          }}
        />
      )}

      {/* ========================================================================= */}
      {/* MODAL 5: ADD / EDIT COMMODITY CATEGORY */}
      {/* ========================================================================= */}
      {isCategoryModalOpen && (
        <CategoryFormModal
          category={editingCategory}
          onClose={() => setIsCategoryModalOpen(false)}
          onSave={async (data) => {
            if (editingCategory) {
              const res = await dataService.updateCommodityCategory(editingCategory.id, data);
              if (res) {
                setCategories(prev => prev.map(c => c.id === res.id ? res : c));
                showToast(`Category ${res.name} updated.`);
              }
            } else {
              const res = await dataService.createCommodityCategory(data as any);
              setCategories(prev => [res, ...prev]);
              showToast(`New category ${res.name} registered.`);
            }
            setIsCategoryModalOpen(false);
          }}
        />
      )}
    </div>
  );
};

// =========================================================================
// SUB-MODAL 1: RULE FORM MODAL
// =========================================================================
interface RuleFormModalProps {
  rule: LegalRule | null;
  categories: string[];
  onClose: () => void;
  onSave: (data: Partial<LegalRule>) => void;
}

const RuleFormModal: React.FC<RuleFormModalProps> = ({ rule, categories, onClose, onSave }) => {
  const [formData, setFormData] = useState({
    rule_id: rule?.rule_id || '',
    rule_name: rule?.rule_name || '',
    category: rule?.category || 'Manufacturer & Packer Identification',
    requirement: rule?.requirement || '',
    applicability_condition: rule?.applicability_condition || 'all_packaged_commodities',
    validation_type: rule?.validation_type || 'PRESENCE',
    validation_expression: rule?.validation_expression || '',
    source_document: rule?.source_document || 'Legal Metrology (Packaged Commodities) Rules, 2011',
    source_section: rule?.source_section || 'Rule 6(1)',
    source_url: rule?.source_url || 'https://consumeraffairs.nic.in/acts-and-rules/legal-metrology',
    effective_from: rule?.effective_from || new Date().toISOString().split('T')[0],
    version: rule?.version || '2024.1',
    amendment_reference: rule?.amendment_reference || '',
    priority: rule?.priority || 80,
    active: rule?.active !== undefined ? rule?.active : true,
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.rule_id || !formData.rule_name || !formData.requirement) {
      alert('Please complete all required fields.');
      return;
    }
    onSave(formData as any);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-lg border border-slate-200 shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto animate-in fade-in zoom-in-95">
        <form onSubmit={handleSubmit}>
          <div className="p-5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {rule ? 'Edit Legal Metrology Rule' : 'Define New Legal Metrology Rule'}
              </h3>
              <p className="text-xs text-slate-500">
                Statutory requirement parameter for deterministic compliance verification
              </p>
            </div>
            <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600">
              ✕
            </button>
          </div>

          <div className="p-5 space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Rule Identifier (Code) <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={formData.rule_id}
                  onChange={(e) => setFormData({ ...formData, rule_id: e.target.value.toUpperCase() })}
                  placeholder="e.g. LM-PC-R06-BARCODE"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded font-mono text-slate-900 focus:bg-white focus:ring-2 focus:ring-[#004a99]"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Validation Engine Type <span className="text-rose-500">*</span>
                </label>
                <select
                  value={formData.validation_type}
                  onChange={(e) => setFormData({ ...formData, validation_type: e.target.value as any })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded text-slate-900 focus:bg-white focus:ring-2 focus:ring-[#004a99]"
                >
                  <option value="PRESENCE">PRESENCE (Mandatory text exists)</option>
                  <option value="UNIT">UNIT (Standard SI unit verification)</option>
                  <option value="MRP">MRP (Statutory Maximum Retail Price)</option>
                  <option value="DATE">DATE (MM/YYYY format)</option>
                  <option value="TEXT_MATCH">TEXT_MATCH (Pattern/Regex match)</option>
                  <option value="NUMERIC">NUMERIC (Threshold check)</option>
                  <option value="CONDITIONAL">CONDITIONAL (Conditional check)</option>
                  <option value="MANUAL_REVIEW">MANUAL_REVIEW (Requires human signoff)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Rule Title <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={formData.rule_name}
                onChange={(e) => setFormData({ ...formData, rule_name: e.target.value })}
                placeholder="e.g. Mandatory Net Quantity Declaration in Standard Metric Units"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded text-slate-900 focus:bg-white focus:ring-2 focus:ring-[#004a99]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Legal Category
                </label>
                <input
                  type="text"
                  value={formData.category}
                  onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                  placeholder="e.g. Quantity & Standard Units"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded text-slate-900 focus:bg-white focus:ring-2 focus:ring-[#004a99]"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Applicability Scope
                </label>
                <input
                  type="text"
                  value={formData.applicability_condition}
                  onChange={(e) => setFormData({ ...formData, applicability_condition: e.target.value })}
                  placeholder="all_packaged_commodities"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded text-slate-900 focus:bg-white focus:ring-2 focus:ring-[#004a99]"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Statutory Requirement Text <span className="text-rose-500">*</span>
              </label>
              <textarea
                required
                rows={3}
                value={formData.requirement}
                onChange={(e) => setFormData({ ...formData, requirement: e.target.value })}
                placeholder="Full text of statutory mandate under Legal Metrology Rules..."
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded text-slate-900 focus:bg-white focus:ring-2 focus:ring-[#004a99]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Source Act / Rules
                </label>
                <input
                  type="text"
                  value={formData.source_document}
                  onChange={(e) => setFormData({ ...formData, source_document: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded text-slate-900"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Section / Rule No.
                </label>
                <input
                  type="text"
                  value={formData.source_section}
                  onChange={(e) => setFormData({ ...formData, source_section: e.target.value })}
                  placeholder="e.g. Rule 6(1)(c)"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded text-slate-900"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Version
                </label>
                <input
                  type="text"
                  value={formData.version}
                  onChange={(e) => setFormData({ ...formData, version: e.target.value })}
                  placeholder="2024.1"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded font-mono text-slate-900"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Effective From Date
                </label>
                <input
                  type="date"
                  value={formData.effective_from}
                  onChange={(e) => setFormData({ ...formData, effective_from: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded text-slate-900"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Amendment Gazette Ref
                </label>
                <input
                  type="text"
                  value={formData.amendment_reference}
                  onChange={(e) => setFormData({ ...formData, amendment_reference: e.target.value })}
                  placeholder="e.g. GSR 779(E) dated 02.11.2021"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded text-slate-900"
                />
              </div>
            </div>
          </div>

          <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-white text-slate-700 font-semibold rounded border border-slate-300 text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 bg-[#004a99] hover:bg-[#003d80] text-white font-bold rounded text-xs shadow-xs"
            >
              {rule ? 'Save Rule Updates' : 'Register New Rule'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// =========================================================================
// SUB-MODAL 2: AMEND RULE VERSION MODAL (STATUTORY VERSIONING)
// =========================================================================
interface AmendRuleVersionModalProps {
  rule: LegalRule;
  onClose: () => void;
  onAmendSuccess: (newRule: LegalRule, supersededRule: LegalRule | null) => void;
}

const AmendRuleVersionModal: React.FC<AmendRuleVersionModalProps> = ({ rule, onClose, onAmendSuccess }) => {
  const [newVersion, setNewVersion] = useState(
    rule.version.includes('.')
      ? `${rule.version.split('.')[0]}.${parseInt(rule.version.split('.')[1] || '1', 10) + 1}`
      : `${new Date().getFullYear()}.1`
  );
  const [amendmentRef, setAmendmentRef] = useState('');
  const [effectiveFrom, setEffectiveFrom] = useState(new Date().toISOString().split('T')[0]);
  const [updatedRequirement, setUpdatedRequirement] = useState(rule.requirement);
  const [updatedValidationExpr, setUpdatedValidationExpr] = useState(rule.validation_expression || '');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleAmend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newVersion || !amendmentRef || !updatedRequirement) {
      alert('Please provide the new version number, amendment reference, and amended requirement text.');
      return;
    }

    setIsSubmitting(true);
    try {
      const { newRule, supersededRule } = await dataService.createRuleVersion(
        rule.id,
        {
          requirement: updatedRequirement,
          validation_expression: updatedValidationExpr,
        },
        amendmentRef,
        newVersion,
        effectiveFrom
      );
      onAmendSuccess(newRule, supersededRule);
    } catch (err) {
      console.error('Failed to create amendment version:', err);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-lg border border-slate-200 shadow-xl w-full max-w-xl animate-in fade-in zoom-in-95">
        <form onSubmit={handleAmend}>
          <div className="p-5 border-b border-slate-200 bg-slate-50 flex items-start justify-between">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded bg-blue-100 text-[#004a99] flex items-center justify-center flex-shrink-0 mt-0.5">
                <History className="w-5 h-5" />
              </div>
              <div>
                <span className="text-[10px] font-mono font-bold uppercase text-[#004a99]">
                  Statutory Rule Amendment & Versioning
                </span>
                <h3 className="text-base font-bold text-slate-900">
                  Amend Rule {rule.rule_id}
                </h3>
              </div>
            </div>
            <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600">
              ✕
            </button>
          </div>

          <div className="p-5 space-y-4 text-xs">
            {/* Versioning Explanation */}
            <div className="p-3 bg-blue-50 border border-blue-200 rounded text-blue-900 space-y-1">
              <strong className="font-semibold block">LEGAL VERSIONING MANDATE:</strong>
              <p className="text-[11px] text-blue-800 leading-relaxed">
                Existing rule version <span className="font-mono font-bold">v{rule.version}</span> will be marked as <strong>superseded</strong> and its historical record preserved for past inspections. A new active version <span className="font-mono font-bold">v{newVersion}</span> will be established with the supplied amendment gazette notification reference.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Previous Version:
                </label>
                <input
                  type="text"
                  disabled
                  value={`v${rule.version} (Active)`}
                  className="w-full px-3 py-2 bg-slate-100 border border-slate-300 rounded font-mono text-slate-600"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  New Version Number <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={newVersion}
                  onChange={(e) => setNewVersion(e.target.value)}
                  placeholder="e.g. 2026.1"
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded font-mono text-slate-900 focus:ring-2 focus:ring-[#004a99]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Gazette Notification Ref <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={amendmentRef}
                  onChange={(e) => setAmendmentRef(e.target.value)}
                  placeholder="e.g. GSR 123(E) dated 15.02.2026"
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded text-slate-900 focus:ring-2 focus:ring-[#004a99]"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Effective Enforcement Date <span className="text-rose-500">*</span>
                </label>
                <input
                  type="date"
                  required
                  value={effectiveFrom}
                  onChange={(e) => setEffectiveFrom(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded text-slate-900 focus:ring-2 focus:ring-[#004a99]"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Amended Requirement Text <span className="text-rose-500">*</span>
              </label>
              <textarea
                required
                rows={4}
                value={updatedRequirement}
                onChange={(e) => setUpdatedRequirement(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded text-slate-900 focus:ring-2 focus:ring-[#004a99]"
              />
            </div>
          </div>

          <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-white text-slate-700 font-semibold rounded border border-slate-300 text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2 bg-[#004a99] hover:bg-[#003d80] text-white font-bold rounded text-xs shadow-xs"
            >
              {isSubmitting ? 'Creating Amendment...' : 'Publish Amended Rule Version'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// =========================================================================
// SUB-MODAL 3: EXEMPTION FORM MODAL
// =========================================================================
interface ExemptionFormModalProps {
  exemption: RuleExemption | null;
  rules: LegalRule[];
  onClose: () => void;
  onSave: (data: Partial<RuleExemption>) => void;
}

const ExemptionFormModal: React.FC<ExemptionFormModalProps> = ({ exemption, rules, onClose, onSave }) => {
  const [formData, setFormData] = useState({
    rule_id: exemption?.rule_id || rules[0]?.rule_id || 'LM-PC-R06-QTY',
    condition: exemption?.condition || '',
    description: exemption?.description || '',
    source_document: exemption?.source_document || 'Legal Metrology (Packaged Commodities) Rules, 2011',
    source_section: exemption?.source_section || 'Rule 26',
    effective_from: exemption?.effective_from || new Date().toISOString().split('T')[0],
    active: exemption?.active !== undefined ? exemption.active : true,
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.condition || !formData.description) {
      alert('Please complete all required fields.');
      return;
    }
    onSave(formData as any);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-lg border border-slate-200 shadow-xl w-full max-w-lg animate-in fade-in zoom-in-95">
        <form onSubmit={handleSubmit}>
          <div className="p-5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {exemption ? 'Edit Statutory Exemption' : 'Add Statutory Exemption (Rule 26)'}
              </h3>
              <p className="text-xs text-slate-500">
                Define statutory conditions under which mandatory declarations are waived
              </p>
            </div>
            <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600">✕</button>
          </div>

          <div className="p-5 space-y-4 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Governing Rule ID <span className="text-rose-500">*</span>
              </label>
              <select
                value={formData.rule_id}
                onChange={(e) => setFormData({ ...formData, rule_id: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded text-slate-900"
              >
                {rules.map((r) => (
                  <option key={r.id} value={r.rule_id}>
                    {r.rule_id} — {r.rule_name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Exemption Condition Identifier <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={formData.condition}
                onChange={(e) => setFormData({ ...formData, condition: e.target.value })}
                placeholder="e.g. small_package_less_than_10g_or_10ml"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded font-mono text-slate-900"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Statutory Exemption Grounds <span className="text-rose-500">*</span>
              </label>
              <textarea
                required
                rows={3}
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                placeholder="Packages containing net weight or measure of 10g or 10ml or less are exempt..."
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded text-slate-900"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Source Document
                </label>
                <input
                  type="text"
                  value={formData.source_document}
                  onChange={(e) => setFormData({ ...formData, source_document: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded text-slate-900"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Section / Rule
                </label>
                <input
                  type="text"
                  value={formData.source_section}
                  onChange={(e) => setFormData({ ...formData, source_section: e.target.value })}
                  placeholder="e.g. Rule 26(a)"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded text-slate-900"
                />
              </div>
            </div>
          </div>

          <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
            <button type="button" onClick={onClose} className="px-4 py-2 bg-white text-slate-700 font-semibold rounded border border-slate-300 text-xs">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 bg-[#004a99] hover:bg-[#003d80] text-white font-bold rounded text-xs shadow-xs">
              Save Exemption
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// =========================================================================
// SUB-MODAL 4: APPLICABILITY FORM MODAL
// =========================================================================
interface ApplicabilityFormModalProps {
  applicability: RuleApplicability | null;
  rules: LegalRule[];
  categories: CommodityCategory[];
  onClose: () => void;
  onSave: (data: Partial<RuleApplicability>) => void;
}

const ApplicabilityFormModal: React.FC<ApplicabilityFormModalProps> = ({ applicability, rules, categories, onClose, onSave }) => {
  const [formData, setFormData] = useState({
    rule_id: applicability?.rule_id || rules[0]?.rule_id || 'LM-PC-R06-MFR',
    condition_type: applicability?.condition_type || 'category',
    condition_value: applicability?.condition_value || 'all',
    category_code: applicability?.category_code || 'ALL',
    priority: applicability?.priority || 50,
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(formData as any);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-lg border border-slate-200 shadow-xl w-full max-w-lg animate-in fade-in zoom-in-95">
        <form onSubmit={handleSubmit}>
          <div className="p-5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {applicability ? 'Edit Applicability Rule' : 'Add Category / Package Applicability'}
              </h3>
              <p className="text-xs text-slate-500">
                Link statutory rule enforcement to specific commodity categories or package attributes
              </p>
            </div>
            <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600">✕</button>
          </div>

          <div className="p-5 space-y-4 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Governing Rule ID <span className="text-rose-500">*</span>
              </label>
              <select
                value={formData.rule_id}
                onChange={(e) => setFormData({ ...formData, rule_id: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded text-slate-900"
              >
                {rules.map((r) => (
                  <option key={r.id} value={r.rule_id}>
                    {r.rule_id} — {r.rule_name}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Condition Type <span className="text-rose-500">*</span>
                </label>
                <select
                  value={formData.condition_type}
                  onChange={(e) => setFormData({ ...formData, condition_type: e.target.value as any })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded text-slate-900"
                >
                  <option value="category">Category Match</option>
                  <option value="package_type">Package Type (Bottle/Pouch/Box)</option>
                  <option value="net_quantity">Net Quantity Threshold</option>
                  <option value="origin">Origin (Imported/Domestic)</option>
                  <option value="channel">Channel (Retail/E-commerce)</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Category Scope
                </label>
                <select
                  value={formData.category_code}
                  onChange={(e) => setFormData({ ...formData, category_code: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded text-slate-900"
                >
                  <option value="ALL">ALL Commodities</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.code}>
                      {c.name} ({c.code})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Target Condition Value <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={formData.condition_value}
                onChange={(e) => setFormData({ ...formData, condition_value: e.target.value })}
                placeholder="e.g. BEVERAGES, FOOD, or quantity > 1kg"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded text-slate-900"
              />
            </div>
          </div>

          <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
            <button type="button" onClick={onClose} className="px-4 py-2 bg-white text-slate-700 font-semibold rounded border border-slate-300 text-xs">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 bg-[#004a99] hover:bg-[#003d80] text-white font-bold rounded text-xs shadow-xs">
              Save Applicability Mapping
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// =========================================================================
// SUB-MODAL 5: CATEGORY FORM MODAL
// =========================================================================
interface CategoryFormModalProps {
  category: CommodityCategory | null;
  onClose: () => void;
  onSave: (data: Partial<CommodityCategory>) => void;
}

const CategoryFormModal: React.FC<CategoryFormModalProps> = ({ category, onClose, onSave }) => {
  const [formData, setFormData] = useState({
    code: category?.code || '',
    name: category?.name || '',
    description: category?.description || '',
    active: category?.active !== undefined ? category.active : true,
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.code || !formData.name) {
      alert('Please enter category code and name.');
      return;
    }
    onSave(formData as any);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-lg border border-slate-200 shadow-xl w-full max-w-md animate-in fade-in zoom-in-95">
        <form onSubmit={handleSubmit}>
          <div className="p-5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {category ? 'Edit Commodity Category' : 'Register Commodity Category'}
              </h3>
              <p className="text-xs text-slate-500">
                Universal taxonomy for packaged consumer goods
              </p>
            </div>
            <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600">✕</button>
          </div>

          <div className="p-5 space-y-4 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Category Code <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={formData.code}
                onChange={(e) => setFormData({ ...formData, code: e.target.value.toUpperCase().replace(/\s+/g, '_') })}
                placeholder="e.g. AUTOMOTIVE_SUPPLIES"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded font-mono text-slate-900"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Category Display Name <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="e.g. Automotive Supplies & Lubricants"
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded text-slate-900"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Description & Example Commodities
              </label>
              <textarea
                rows={3}
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                placeholder="Engine oils, coolants, car cleaners, tyre inflators..."
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded text-slate-900"
              />
            </div>
          </div>

          <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
            <button type="button" onClick={onClose} className="px-4 py-2 bg-white text-slate-700 font-semibold rounded border border-slate-300 text-xs">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 bg-[#004a99] hover:bg-[#003d80] text-white font-bold rounded text-xs shadow-xs">
              Save Category
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
