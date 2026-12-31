import React, { useState, useEffect } from 'react';
import {
  GeneratedReport,
  Inspection,
  PremiseDetails,
} from '../../types';
import { evidenceSources } from '../../services/cropService';
import { EvidenceCrop } from './EvidenceCrop';
import { PremiseForm } from './PremiseForm';
import { AuditTrail } from './AuditTrail';
import { sha256Hex } from '../../services/captureMetadata';
import { useAuth } from '../../context/AuthContext';
import { dataService } from '../../services/dataService';
import {
  buildReportModel,
  generateReportFiles,
  triggerFileDownload,
  STATUTORY_LEGAL_SAFETY_DISCLAIMER,
} from '../../services/reportGenerator';
import {
  ShieldCheck,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  FileText,
  Printer,
  Download,
  Calendar,
  User,
  Package,
  ArrowLeft,
  Scale,
  Building2,
  Check,
  AlertCircle,
  Clock,
  FileDown,
  History,
  Sparkles,
} from 'lucide-react';

interface InspectionReportViewProps {
  inspection: Inspection;
  /** What still stands in the way of sealing the record. */
  blockers: string[];
  onPremiseChange: (next: PremiseDetails) => void;
  onBackToCompliance: () => void;
  onSaveAndExit: () => void;
  onFinalize: () => Promise<void>;
}

export const InspectionReportView: React.FC<InspectionReportViewProps> = ({
  inspection,
  blockers,
  onPremiseChange,
  onBackToCompliance,
  onSaveAndExit,
  onFinalize,
}) => {
  const inspectionId = inspection.inspection_id;
  const inspectionDate = inspection.inspection_date;
  const commodity = inspection.commodity_identification;
  const product = inspection.product;
  const evaluationResults = inspection.evaluation_results ?? [];
  const summary = inspection.compliance_summary!;
  const images = inspection.images ?? [];
  const processing = inspection.extraction_result?.image_processing;
  const [signedOff, setSignedOff] = useState(false);
  const [isFinalizing, setIsFinalizing] = useState(false);
  const { user } = useAuth();
  const inspectorName = user?.full_name || inspection.inspector_name || 'Inspecting Officer';
  const [existingReports, setExistingReports] = useState<GeneratedReport[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [activeReport, setActiveReport] = useState<GeneratedReport | null>(null);
  const [generationToast, setGenerationToast] = useState<string | null>(null);

  // Load existing reports for this inspection
  useEffect(() => {
    async function loadReports() {
      try {
        const reps = await dataService.getReports(inspectionId);
        setExistingReports(reps);
        if (reps.length > 0) {
          setActiveReport(reps[0]);
        }
      } catch (e) {
        console.error('Failed to load reports:', e);
      }
    }
    loadReports();
  }, [inspectionId]);

  const handleGenerateReport = async (): Promise<GeneratedReport | null> => {
    if (!user) return null;
    setIsGenerating(true);
    try {
      const chain = await dataService.verifyAuditChain();
      const newReportModel = buildReportModel(inspection, user, existingReports.length, chain?.valid ? chain.head_hash : undefined);
      const { pdfBlob, docxBlob } = await generateReportFiles(newReportModel);

      // Save versioned report to storage and repository
      const savedReport = await dataService.saveReport(newReportModel, pdfBlob, docxBlob);
      const updatedList = [savedReport, ...existingReports];
      await dataService.recordAudit(inspectionId, 'REPORT_GENERATED', user.id, {
        report_id: savedReport.report_id,
        version: savedReport.version,
        pdf_sha256: await sha256Hex(pdfBlob),
        docx_sha256: await sha256Hex(docxBlob),
      });
      setExistingReports(updatedList);
      setActiveReport(savedReport);

      setGenerationToast(`Enforcement Report Version ${savedReport.version} generated & archived successfully.`);
      setTimeout(() => setGenerationToast(null), 4000);
      return savedReport;
    } catch (err: any) {
      console.error('Failed to generate report:', err);
      alert('Error generating report: ' + (err?.message || 'Unknown error'));
      return null;
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDownloadFormat = async (format: 'pdf' | 'docx', targetReport?: GeneratedReport) => {
    let r = targetReport || activeReport;
    if (!r) {
      r = await handleGenerateReport();
      if (!r) return;
    }

    const { pdfBlob, docxBlob, pdfFileName, docxFileName } = await generateReportFiles(r);
    if (format === 'pdf') {
      triggerFileDownload(pdfBlob, pdfFileName);
    } else {
      triggerFileDownload(docxBlob, docxFileName);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const violations = evaluationResults.filter((r) => r.result === 'FAIL' || r.result === 'NON_COMPLIANT');
  const notObserved = evaluationResults.filter((r) => r.result === 'NOT_OBSERVED');
  const unclear = evaluationResults.filter((r) => r.result === 'UNCLEAR');

  return (
    <div id="inspection-report-view" className="space-y-6">
      {/* Top Action Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200 print:hidden">
        <div>
          <span className="text-[10px] font-mono uppercase font-bold text-slate-500">
            Official Statutory Record • Step 5 of 5
          </span>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">
            Legal Metrology Inspection Audit Report
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Generate / New Version Report Action */}
          <button
            type="button"
            onClick={handleGenerateReport}
            disabled={isGenerating}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#004a99] bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded shadow-2xs transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{isGenerating ? 'Archiving Snapshot...' : existingReports.length > 0 ? '+ New Report Version' : 'Generate Formal Report'}</span>
          </button>

          {/* Download PDF */}
          <button
            type="button"
            onClick={() => handleDownloadFormat('pdf')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded shadow-2xs"
            title="Download Fixed Submission-Ready PDF"
          >
            <Download className="w-3.5 h-3.5 text-rose-600" />
            <span>Download PDF</span>
          </button>

          {/* Download Editable DOCX */}
          <button
            type="button"
            onClick={() => handleDownloadFormat('docx')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded shadow-2xs"
            title="Download Editable Word (DOCX) Format"
          >
            <FileDown className="w-3.5 h-3.5 text-blue-600" />
            <span>Editable DOCX</span>
          </button>

          {/* Print */}
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded shadow-2xs"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print Certificate</span>
          </button>

          {/* Save & Finish */}
          <button
            type="button"
            onClick={onSaveAndExit}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded shadow-2xs"
          >
            <Check className="w-4 h-4" />
            <span>Save &amp; exit</span>
          </button>
        </div>
      </div>

      <div className="print:hidden">
        <PremiseForm value={inspection.premise ?? {}} onChange={onPremiseChange} />
      </div>

      {/* Toast Notice */}
      {generationToast && (
        <div className="p-3 bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-semibold rounded flex items-center justify-between shadow-xs print:hidden animate-fade-in">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>{generationToast}</span>
          </div>
          <span className="text-[10px] text-emerald-700 uppercase font-mono">Report Stored</span>
        </div>
      )}

      {/* Report Versions Bar (if multiple versions exist) */}
      {existingReports.length > 0 && (
        <div className="bg-slate-50 border border-slate-200 rounded p-3 text-xs space-y-2 print:hidden">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 font-bold text-slate-800 uppercase tracking-wider text-[11px]">
              <History className="w-3.5 h-3.5 text-[#004a99]" />
              <span>Archived Report Versions ({existingReports.length})</span>
            </div>
            <span className="text-[10px] text-slate-500 italic">
              Regenerating never overwrites prior filed reports
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {existingReports.map((rep) => (
              <div
                key={rep.id}
                className={`flex items-center gap-2 px-2.5 py-1 rounded border text-[11px] font-mono ${
                  activeReport?.id === rep.id
                    ? 'bg-white border-[#004a99] text-[#004a99] shadow-2xs font-bold'
                    : 'bg-white/60 border-slate-200 text-slate-600 hover:bg-white'
                }`}
              >
                <span>v{rep.version} ({new Date(rep.generated_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})</span>
                <button
                  type="button"
                  onClick={() => handleDownloadFormat('pdf', rep)}
                  className="text-rose-600 hover:underline text-[10px]"
                  title="Download PDF"
                >
                  [PDF]
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadFormat('docx', rep)}
                  className="text-blue-600 hover:underline text-[10px]"
                  title="Download DOCX"
                >
                  [DOCX]
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Printable Report Canvas */}
      <div id="official-statutory-certificate" className="bg-white border border-slate-300 rounded-lg p-6 sm:p-8 shadow-sm space-y-6 text-slate-900 text-xs">
        {/* Government Header */}
        <div className="text-center pb-6 border-b-2 border-slate-900 space-y-1">
          <div className="text-[11px] font-bold tracking-widest text-slate-600 uppercase">
            Government of India • Ministry of Consumer Affairs, Food & Public Distribution
          </div>
          <h1 className="text-lg sm:text-xl font-black text-slate-950 tracking-tight uppercase">
            Directorate of Legal Metrology
          </h1>
          <div className="text-xs font-medium text-slate-700">
            Inspection Verification Certificate & Statutory Audit Under The Legal Metrology Act, 2009
          </div>
          {activeReport && (
            <div className="inline-block mt-1 font-mono text-[10px] bg-slate-100 text-slate-700 px-2 py-0.5 rounded border border-slate-300">
              Snapshot Version: {activeReport.version} • Generated: {new Date(activeReport.generated_at).toLocaleString('en-IN')}
            </div>
          )}
        </div>

        {/* Certificate Reference Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 p-3.5 bg-slate-50 border border-slate-200 rounded">
          <div>
            <span className="text-[10px] text-slate-500 block uppercase font-bold">Inspection Audit ID</span>
            <span className="font-mono font-bold text-slate-950 text-sm">{inspectionId}</span>
          </div>
          <div>
            <span className="text-[10px] text-slate-500 block uppercase font-bold">Date of Inspection</span>
            <span className="font-semibold text-slate-800">
              {new Date(inspectionDate).toLocaleDateString('en-IN', {
                year: 'numeric',
                month: 'short',
                day: 'numeric',
              })}
            </span>
          </div>
          <div>
            <span className="text-[10px] text-slate-500 block uppercase font-bold">Authorized Officer</span>
            <span className="font-semibold text-slate-800">{inspectorName}</span>
          </div>
          <div>
            <span className="text-[10px] text-slate-500 block uppercase font-bold">Final Legal Finding</span>
            <span className={`font-bold font-mono uppercase text-xs ${
              summary.overall_status === 'compliant' ? 'text-emerald-700' :
              summary.overall_status === 'potential_non_compliant' ? 'text-rose-700' : 'text-amber-700'
            }`}>
              {summary.overall_status === 'compliant' ? 'COMPLIANT (PASSED)' :
               summary.overall_status === 'potential_non_compliant' ? 'NON-COMPLIANT (VIOLATIONS)' : 'NEEDS REVIEW'}
            </span>
          </div>
        </div>

        {/* Universal Commodity Profile */}
        <div className="space-y-2">
          <h3 className="font-bold text-slate-900 text-xs uppercase tracking-wider flex items-center gap-1.5 border-b border-slate-200 pb-1.5">
            <Package className="w-3.5 h-3.5 text-[#004a99]" />
            Inspected Packaged Commodity Profile
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50/50 p-3 rounded border border-slate-200">
            <div>
              <span className="text-slate-500 block text-[10px]">Commodity / Product Name:</span>
              <span className="font-bold text-slate-900">{commodity?.product_name || product?.product_name || 'Packaged Commodity'}</span>
            </div>
            <div>
              <span className="text-slate-500 block text-[10px]">Category Classification:</span>
              <span className="font-semibold text-slate-800 font-mono">{commodity?.category || product?.category || 'GENERAL'}</span>
            </div>
            <div>
              <span className="text-slate-500 block text-[10px]">Brand / Trade Name:</span>
              <span className="font-semibold text-slate-800">{commodity?.brand || product?.brand || 'N/A'}</span>
            </div>
            <div>
              <span className="text-slate-500 block text-[10px]">Packaging Material / Type:</span>
              <span className="font-semibold text-slate-800 capitalize">{commodity?.package_type || 'Standard Packaged Commodity'}</span>
            </div>
          </div>
        </div>

        {/* Statutory Compliance Summary */}
        <div className="space-y-2">
          <h3 className="font-bold text-slate-900 text-xs uppercase tracking-wider flex items-center gap-1.5 border-b border-slate-200 pb-1.5">
            <Scale className="w-3.5 h-3.5 text-[#004a99]" />
            Statutory Rule Compliance Matrix (Rules 2011)
          </h3>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-center">
            <div className="p-3 bg-slate-50 rounded border border-slate-200">
              <span className="text-[10px] uppercase font-bold text-slate-500">Applicable Rules</span>
              <div className="text-xl font-bold font-mono text-slate-900 mt-0.5">{summary.total_rules}</div>
            </div>
            <div className="p-3 bg-emerald-50 rounded border border-emerald-200">
              <span className="text-[10px] uppercase font-bold text-emerald-800">Compliant (Passed)</span>
              <div className="text-xl font-bold font-mono text-emerald-700 mt-0.5">{summary.passed}</div>
            </div>
            <div className="p-3 bg-rose-50 rounded border border-rose-200">
              <span className="text-[10px] uppercase font-bold text-rose-800">Violations (Failed)</span>
              <div className="text-xl font-bold font-mono text-rose-700 mt-0.5">{summary.failed}</div>
            </div>
            <div className="p-3 bg-amber-50 rounded border border-amber-200">
              <span className="text-[10px] uppercase font-bold text-amber-800">Not Observed</span>
              <div className="text-xl font-bold font-mono text-amber-700 mt-0.5">{summary.not_observed}</div>
            </div>
            <div className="p-3 bg-slate-100 rounded border border-slate-200">
              <span className="text-[10px] uppercase font-bold text-slate-700">Exemptions Applied</span>
              <div className="text-xl font-bold font-mono text-slate-800 mt-0.5">{summary.exempt}</div>
            </div>
          </div>
        </div>

        {/* Violations and Statutory Non-Compliance Table */}
        {violations.length > 0 && (
          <div className="space-y-2">
            <div className="p-2.5 bg-rose-50 border border-rose-300 rounded text-rose-900 font-bold text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 flex-shrink-0" />
              <span>Statutory Non-Compliance & Legal Metrology Breaches ({violations.length})</span>
            </div>

            <table className="w-full text-left text-xs border border-slate-200">
              <thead className="bg-slate-100 uppercase text-[10px] font-bold text-slate-700 border-b border-slate-200">
                <tr>
                  <th scope="col" className="p-2.5">Rule ID & Version</th>
                  <th scope="col" className="p-2.5">Statutory Requirement</th>
                  <th scope="col" className="p-2.5">Observed Finding</th>
                  <th scope="col" className="p-2.5">Evidence</th>
                  <th scope="col" className="p-2.5">Legal Act Citation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {violations.map((v) => (
                  <tr key={v.id} className="bg-rose-50/30">
                    <td className="p-2.5 font-mono font-bold text-rose-900 whitespace-nowrap">
                      {v.rule_id} <span className="block text-[10px] font-normal text-slate-600">v{v.rule_version} {v.rulepack_id}</span>
                    </td>
                    <td className="p-2.5 max-w-xs">
                      <div className="font-semibold text-slate-900">{v.rule_name}</div>
                      <p className="text-[11px] text-slate-600">{v.requirement}</p>
                    </td>
                    <td className="p-2.5 text-slate-800 text-[11px]">{v.reason}</td>
                    <td className="p-2.5 w-48">
                      <EvidenceCrop label="Original" source={evidenceSources(v, images, processing).original} emptyText="Officer observation" />
                    </td>
                    <td className="p-2.5 font-mono text-[10px] text-slate-600 whitespace-nowrap">
                      {v.source_document} {v.source_section ? `(${v.source_section})` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Complete Evaluation Table */}
        <div className="space-y-2">
          <h3 className="font-bold text-slate-900 text-xs uppercase tracking-wider flex items-center gap-1.5 border-b border-slate-200 pb-1.5">
            <FileText className="w-3.5 h-3.5 text-[#004a99]" />
            Itemized Statutory Rule Evaluation Register
          </h3>

          <div className="border border-slate-200 rounded overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 uppercase text-[10px] font-bold text-slate-600 border-b border-slate-200">
                <tr>
                  <th scope="col" className="p-2.5">Rule ID</th>
                  <th scope="col" className="p-2.5">Declaration Mandate</th>
                  <th scope="col" className="p-2.5">Packaging Evidence Value</th>
                  <th scope="col" className="p-2.5">Legal Metrology Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-800">
                {evaluationResults.map((r) => (
                  <tr key={r.id}>
                    <td className="p-2.5 font-mono font-bold text-slate-900 whitespace-nowrap">
                      {r.rule_id}
                    </td>
                    <td className="p-2.5">
                      <div className="font-semibold text-slate-900">{r.rule_name}</div>
                      <span className="text-[10px] text-slate-500">{r.category}</span>
                    </td>
                    <td className="p-2.5 font-mono text-[11px]">
                      {r.evidence_value !== null && r.evidence_value !== undefined ? String(r.evidence_value) : <em className="text-slate-400">Not observed</em>}
                    </td>
                    <td className="p-2.5 whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold font-mono ${
                        r.result === 'PASS' || r.result === 'COMPLIANT' ? 'bg-emerald-100 text-emerald-800' :
                        r.result === 'FAIL' || r.result === 'NON_COMPLIANT' ? 'bg-rose-100 text-rose-800' :
                        r.result === 'NOT_OBSERVED' ? 'bg-amber-100 text-amber-800' :
                        r.result === 'UNCLEAR' ? 'bg-orange-100 text-orange-800' : 'bg-slate-100 text-slate-700'
                      }`}>
                        {r.result}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Captured Evidence Gallery Strip in Report */}
        {images.length > 0 && (
          <div className="space-y-2">
            <h3 className="font-bold text-slate-900 text-xs uppercase tracking-wider border-b border-slate-200 pb-1.5">
              Photographic Evidence Log ({images.length} Assets Attached)
            </h3>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {images.map((img) => (
                <div key={img.id} className="border border-slate-200 rounded overflow-hidden bg-slate-900">
                  <div className="h-20">
                    <img src={img.image_url} alt={img.image_type} className="w-full h-full object-cover" />
                  </div>
                  <div className="p-1 bg-slate-100 text-[9px] font-mono text-center uppercase font-bold text-slate-700 truncate">
                    {img.image_type}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Prompt 4 Statutory Legal Safety Disclaimer */}
        <div className="p-3 bg-slate-50 border-l-4 border-[#004a99] rounded text-[11px] text-slate-600 space-y-1">
          <div className="font-bold text-slate-900 uppercase text-[10px] tracking-wider flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[#004a99]" />
            Statutory Legal Safety & Authority Disclaimer
          </div>
          <p className="italic leading-relaxed">
            {STATUTORY_LEGAL_SAFETY_DISCLAIMER}
          </p>
        </div>

        {/* Sign-off & Official Seal Block */}
        <div className="pt-8 border-t-2 border-slate-300 grid grid-cols-2 gap-8 text-xs">
          <div>
            <span className="font-bold uppercase block text-slate-600 text-[10px]">Statutory Inspection Authority</span>
            <p className="font-semibold text-slate-900 mt-1">Legal Metrology Department</p>
            <p className="text-slate-500 text-[11px]">Enforcement Wing • Standards of Weights and Measures</p>
          </div>

          <div className="text-right">
            <div className="inline-block border-b border-slate-400 pb-1 min-w-[180px] text-center">
              <span className="font-bold text-slate-900">{inspectorName}</span>
            </div>
            <span className="block text-[10px] uppercase font-semibold text-slate-500 mt-1">
              Authorized Inspecting Officer Signature
            </span>
          </div>
        </div>
      </div>

      <AuditTrail inspectionId={inspectionId} />

      {/* Sign-off */}
      <section className="bg-white border-2 border-[#111111] rounded p-4 space-y-3 print:hidden">
        <h3 className="text-sm font-bold text-slate-900">Finalize this inspection</h3>
        {blockers.length > 0 ? (
          <ul className="list-disc list-inside text-xs text-slate-800 space-y-1">
            {blockers.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        ) : (
          <label className="flex items-start gap-2 text-xs text-slate-900">
            <input type="checkbox" checked={signedOff} onChange={(e) => setSignedOff(e.target.checked)} className="mt-0.5" />
            <span>
              I, {inspectorName}, examined this pack and confirm the findings above. The record and its photos will be locked.
            </span>
          </label>
        )}
        <button
          id="btn-finalize"
          type="button"
          disabled={blockers.length > 0 || !signedOff || isFinalizing}
          onClick={async () => {
            setIsFinalizing(true);
            try {
              if (await handleGenerateReport()) await onFinalize();
            } finally {
              setIsFinalizing(false);
            }
          }}
          className="px-5 py-2 text-xs font-bold bg-[#B8F22D] text-[#111111] border-2 border-[#111111] rounded disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {isFinalizing ? 'Sealing record...' : 'Sign and finalize'}
        </button>
      </section>

      {/* Bottom Actions */}
      <div className="flex items-center justify-between pt-4 border-t border-slate-200 print:hidden">
        <button
          type="button"
          onClick={onBackToCompliance}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded shadow-2xs"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Rules Compliance Evaluation</span>
        </button>

      </div>
    </div>
  );
};
