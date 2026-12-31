import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { isSupabaseConfigured, isOfflineMode } from '../../supabase/client';
import { aiService, VisionHealthStatus } from '../../services/aiService';
import { AccessRestricted } from '../common/AccessRestricted';
import schemaSQL from '../../supabase/schema.sql?raw';
import fssaiRulesSQL from '../../supabase/fssai_rules.sql?raw';
import {
  Database,
  ShieldCheck,
  Server,
  Key,
  FolderLock,
  Copy,
  Check,
  Code2,
  Activity,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Eye,
  EyeOff,
  Trash2,
} from 'lucide-react';

interface SystemConfigPageProps {
  onBackToDashboard: () => void;
}

type FeedbackBanner = {
  type: 'success' | 'info' | 'error';
  message: string;
} | null;

export const SystemConfigPage: React.FC<SystemConfigPageProps> = ({ onBackToDashboard }) => {
  const { isAdmin } = useAuth();

  const [localVisionUrl, setLocalVisionUrl] = useState<string>(() => aiService.getLocalVisionConfig().url);
  const [localVisionModel, setLocalVisionModel] = useState<string>(() => aiService.getLocalVisionConfig().model || 'qwen2.5vl:7b');
  const [keyBanner, setKeyBanner] = useState<FeedbackBanner>(null);

  const [isTestingHealth, setIsTestingHealth] = useState(false);
  const [healthStatus, setHealthStatus] = useState<VisionHealthStatus | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);

  useEffect(() => {
    aiService.checkHealth().then(setHealthStatus).catch(() => {});
  }, []);

  const [activeSqlTab, setActiveSqlTab] = useState<'schema' | 'fssai'>('schema');
  const [copiedTarget, setCopiedTarget] = useState<'schema' | 'fssai' | null>(null);

  if (!isAdmin) {
    return <AccessRestricted onBackToDashboard={onBackToDashboard} />;
  }

  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || 'Not configured in environment';
  const hasAnonKey = Boolean(import.meta.env.VITE_SUPABASE_ANON_KEY);

  const handleTestVisionHealth = async () => {
    setIsTestingHealth(true);
    setHealthError(null);
    try {
      const status = await aiService.checkHealth();
      setHealthStatus(status);
    } catch (err: any) {
      setHealthStatus(null);
      setHealthError(err?.message || 'Unable to reach /api/health endpoint.');
    } finally {
      setIsTestingHealth(false);
    }
  };

  const handleCopySql = (target: 'schema' | 'fssai') => {
    const sqlText = target === 'schema' ? schemaSQL : fssaiRulesSQL;
    navigator.clipboard.writeText(sqlText);
    setCopiedTarget(target);
    setTimeout(() => {
      setCopiedTarget((prev) => (prev === target ? null : prev));
    }, 2200);
  };

  return (
    <div id="system-config-page" className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">System & Database Architecture</h1>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-blue-100 text-[#004a99] font-bold uppercase">
              Admin Only
            </span>
          </div>
          <p className="text-xs text-slate-500">
            Supabase PostgreSQL schema, FSSAI regulatory seeds, Groq Vision OCR engine, and storage parameters
          </p>
        </div>
      </div>

      {/* Connectivity & Environment State Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Backend Engine */}
        <div className="bg-white border border-slate-200 rounded p-4 shadow-xs">
          <div className="flex items-center gap-2 text-slate-500 text-[10px] font-bold uppercase tracking-wider mb-2">
            <Database className="w-4 h-4 text-[#004a99]" />
            Database Engine
          </div>
          <div className="text-sm font-bold text-slate-900">
            {isOfflineMode
              ? healthStatus?.local_db?.engine || 'Localhost SQLite (WAL)'
              : isSupabaseConfigured
              ? 'Supabase Cloud PostgreSQL'
              : 'Local Persistence Engine'}
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            {isOfflineMode
              ? '100% Offline Localhost SQLite + Disk Uploads active'
              : isSupabaseConfigured
              ? 'Live REST & Realtime connection active'
              : 'Offline local database mode active'}
          </p>
        </div>

        {/* Database Location / Endpoint */}
        <div className="bg-white border border-slate-200 rounded p-4 shadow-xs">
          <div className="flex items-center gap-2 text-slate-500 text-[10px] font-bold uppercase tracking-wider mb-2">
            <Server className="w-4 h-4 text-[#004a99]" />
            {isOfflineMode ? 'Local SQLite Path' : 'Supabase Endpoint'}
          </div>
          <div className="text-xs font-mono font-semibold text-slate-800 truncate" title={healthStatus?.local_db?.db_path || supabaseUrl}>
            {isOfflineMode ? healthStatus?.local_db?.db_path || './data/lm_scanner.sqlite' : supabaseUrl}
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            {isOfflineMode ? 'Zero external network calls (127.0.0.1)' : 'Managed via VITE_SUPABASE_URL'}
          </p>
        </div>

        {/* Offline OCR & Backup */}
        <div className="bg-white border border-slate-200 rounded p-4 shadow-xs">
          <div className="flex items-center gap-2 text-slate-500 text-[10px] font-bold uppercase tracking-wider mb-2">
            <Key className="w-4 h-4 text-[#004a99]" />
            {isOfflineMode ? 'Offline OCR & Backup' : 'Public Anonymous Key'}
          </div>
          <div className="text-xs font-mono font-semibold text-slate-800">
            {isOfflineMode
              ? healthStatus?.model || 'Windows WinRT + Tesseract WASM'
              : hasAnonKey
              ? '•••••••• (Injected via .env)'
              : 'Not Configured in .env'}
          </div>
          <div className="mt-1.5 flex items-center gap-2">
            <a
              href="/api/local/backup"
              download={`truth_in_offline_backup_${new Date().toISOString().slice(0, 10)}.json`}
              className="text-[11px] font-bold text-[#004a99] underline hover:opacity-80"
            >
              Export Offline SQLite JSON Backup
            </a>
          </div>
        </div>
      </div>

      {/* Groq Vision Multimodal AI Engine Configuration */}
      <div className="bg-white border border-slate-200 rounded p-5 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div>
            <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
              <Server className="w-4 h-4 text-[#004a99]" />
              Groq Vision Multimodal AI Engine
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Multimodal label OCR with automatic provider fallback (<code className="font-mono text-slate-800">GROQ_API_KEY</code> → <code className="font-mono text-slate-800">OPENROUTER_API_KEY</code> → <code className="font-mono text-slate-800">GEMINI_API_KEY</code>)
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-bold border border-emerald-200">
              Zero Mock Data • 100% Real Image OCR
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <p className="md:col-span-8 text-xs text-slate-700">
            Vision API keys are read from the server&apos;s <code className="font-mono">.env</code> file only. They are never sent to or stored in this browser.
          </p>
          <div className="md:col-span-4 flex items-center justify-end">
            <button
              type="button"
              onClick={handleTestVisionHealth}
              disabled={isTestingHealth}
              id="btn-test-vision-health"
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-bold rounded shadow-xs transition-colors"
            >
              {isTestingHealth ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Activity className="w-3.5 h-3.5 text-emerald-400" />
              )}
              <span>Test Vision API Health</span>
            </button>
          </div>
        </div>

        {/* Localhost Vision LLM (Ollama / LM Studio) Optional Configuration */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end pt-2 border-t border-slate-100">
          <div className="md:col-span-5">
            <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
              Optional Local Vision LLM URL (Ollama / LM Studio)
            </label>
            <input
              type="text"
              value={localVisionUrl}
              onChange={(e) => setLocalVisionUrl(e.target.value)}
              placeholder="http://127.0.0.1:11434 (leave empty for built-in OS OCR)"
              className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded text-slate-900 font-mono"
            />
          </div>
          <div className="md:col-span-4">
            <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
              Local Vision Model Name
            </label>
            <input
              type="text"
              value={localVisionModel}
              onChange={(e) => setLocalVisionModel(e.target.value)}
              placeholder="qwen2.5vl:7b or llava"
              className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded text-slate-900 font-mono"
            />
          </div>
          <div className="md:col-span-3">
            <button
              type="button"
              onClick={() => {
                aiService.setLocalVisionConfig(localVisionUrl, localVisionModel);
                setKeyBanner({
                  type: 'success',
                  message: localVisionUrl.trim()
                    ? `Local Vision LLM configured (${localVisionUrl.trim()} • ${localVisionModel.trim()}).`
                    : 'Cleared custom Local Vision URL — using built-in Windows WinRT / Tesseract offline OCR.',
                });
              }}
              className="w-full px-3 py-2 bg-[#004a99] hover:bg-[#003d80] text-white text-xs font-bold rounded shadow-xs transition-colors"
            >
              Save Local Vision
            </button>
          </div>
        </div>

        {/* Inline Save/Clear Feedback Banner */}
        {keyBanner && (
          <div
            role="status"
            className={`flex items-center justify-between gap-2 px-3 py-2 rounded border text-xs ${
              keyBanner.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : keyBanner.type === 'error'
                ? 'bg-red-50 border-red-200 text-red-800'
                : 'bg-slate-50 border-slate-200 text-slate-700'
            }`}
          >
            <div className="flex items-center gap-2">
              {keyBanner.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-slate-500 shrink-0" />
              )}
              <span>{keyBanner.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setKeyBanner(null)}
              className="text-[11px] font-semibold underline opacity-75 hover:opacity-100"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Live Vision API Health Result Panel */}
        {healthError && (
          <div className="flex items-center gap-2 px-3 py-2.5 rounded border bg-red-50 border-red-200 text-red-800 text-xs">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            <div>
              <span className="font-bold">Vision API Health Check Failed:</span> {healthError}
            </div>
          </div>
        )}

        {healthStatus && (
          <div className="p-3.5 rounded border border-slate-200 bg-slate-50 space-y-2">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>Live Vision Endpoint Status: {healthStatus.status.toUpperCase()}</span>
              </div>
              <span className="text-[11px] font-mono text-slate-500">
                Checked {new Date(healthStatus.timestamp).toLocaleTimeString()}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1 text-xs">
              <div className="bg-white border border-slate-200 rounded px-3 py-2">
                <div className="text-[10px] font-bold uppercase text-slate-500">Provider</div>
                <div className="font-mono font-bold text-slate-900 mt-0.5 uppercase">
                  {healthStatus.provider}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded px-3 py-2">
                <div className="text-[10px] font-bold uppercase text-slate-500">Active Vision Model</div>
                <div className="font-mono font-bold text-[#004a99] mt-0.5 truncate">
                  {healthStatus.model}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded px-3 py-2">
                <div className="text-[10px] font-bold uppercase text-slate-500">Server GROQ_API_KEY</div>
                <div className="mt-0.5 flex items-center gap-1.5 font-semibold">
                  {healthStatus.groq_configured ? (
                    <span className="text-emerald-700">Configured in Server Env</span>
                  ) : (
                    <span className="text-amber-700">
                      {healthStatus.offline_mode ? 'Not used in offline mode' : 'Missing: set GROQ_API_KEY in .env'}
                    </span>
                  )}
                </div>
              </div>
            </div>
            {healthStatus.providers_configured && healthStatus.providers_configured.length > 0 && (
              <div className="text-[11px] font-mono text-slate-600 pt-1">
                Fallback chain:{' '}
                {healthStatus.providers_configured.map((p) => `${p.provider} (${p.model})`).join(' → ')}
              </div>
            )}
          </div>
        )}

        <p className="text-[11px] text-slate-500">
          Keys can be configured permanently in the server environment via{' '}
          <code className="font-mono text-slate-700 bg-slate-100 px-1 py-0.5 rounded">GROQ_API_KEY</code> (and optional{' '}
          <code className="font-mono text-slate-700 bg-slate-100 px-1 py-0.5 rounded">GROQ_MODEL</code>, defaulting to{' '}
          <code className="font-mono text-slate-700 bg-slate-100 px-1 py-0.5 rounded">qwen/qwen3.8-27b</code>). Client overrides are transmitted securely via{' '}
          <code className="font-mono text-slate-700 bg-slate-100 px-1 py-0.5 rounded">x-groq-api-key</code>.
        </p>
      </div>

      {/* Storage Buckets Config */}
      <div className="bg-white border border-slate-200 rounded p-5 shadow-xs space-y-3">
        <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
          <FolderLock className="w-4 h-4 text-[#004a99]" />
          Prepared Supabase Storage Buckets
        </h2>
        <p className="text-xs text-slate-500">
          Dedicated secure storage buckets configured for inspection workflow assets:
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
          <div className="p-3 bg-slate-50 border border-slate-200 rounded text-xs">
            <div className="font-mono font-bold text-slate-900">product-images</div>
            <p className="text-slate-500 text-[11px] mt-1">Master commodity packaging & label reference artwork</p>
          </div>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded text-xs">
            <div className="font-mono font-bold text-slate-900">inspection-images</div>
            <p className="text-slate-500 text-[11px] mt-1">Field officer photographs of physical samples and labels</p>
          </div>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded text-xs">
            <div className="font-mono font-bold text-slate-900">reports</div>
            <p className="text-slate-500 text-[11px] mt-1">Signed PDF inspection reports and statutory violation notices</p>
          </div>
        </div>
      </div>

      {/* Database Schema & FSSAI Rules SQL Viewer */}
      <div className="bg-white border border-slate-200 rounded p-5 shadow-xs space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
              <Code2 className="w-4 h-4 text-[#004a99]" />
              Supabase PostgreSQL Schema & FSSAI Rules SQL
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Run <code className="font-mono text-slate-700">schema.sql</code> first to create core tables & RLS policies, then run{' '}
              <code className="font-mono text-slate-700">fssai_rules.sql</code> to seed FSSAI (Labelling & Display) Regulations, 2020 rules.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleCopySql('schema')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#004a99] hover:bg-blue-50 border border-slate-300 rounded shadow-2xs transition-colors"
            >
              {copiedTarget === 'schema' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Copied schema.sql</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-[#004a99]" />
                  <span>Copy Schema SQL (schema.sql)</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleCopySql('fssai')}
              id="btn-copy-fssai-sql"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded shadow-2xs transition-colors"
            >
              {copiedTarget === 'fssai' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Copied fssai_rules.sql</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Copy FSSAI Rules SQL (fssai_rules.sql)</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* SQL File Switcher Tabs */}
        <div className="flex items-center gap-1 border-b border-slate-200 pt-1">
          <button
            type="button"
            onClick={() => setActiveSqlTab('schema')}
            className={`px-3 py-1.5 text-xs font-bold border-b-2 transition-colors ${
              activeSqlTab === 'schema'
                ? 'border-[#004a99] text-[#004a99]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            src/supabase/schema.sql
          </button>
          <button
            type="button"
            onClick={() => setActiveSqlTab('fssai')}
            className={`px-3 py-1.5 text-xs font-bold border-b-2 transition-colors ${
              activeSqlTab === 'fssai'
                ? 'border-emerald-700 text-emerald-800'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            src/supabase/fssai_rules.sql
          </button>
        </div>

        <div className="bg-slate-900 rounded p-4 text-slate-200 font-mono text-[11px] overflow-x-auto max-h-96 overflow-y-auto leading-relaxed border border-slate-800">
          <pre>{activeSqlTab === 'schema' ? schemaSQL : fssaiRulesSQL}</pre>
        </div>
      </div>
    </div>
  );
};
