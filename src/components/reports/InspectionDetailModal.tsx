import React, { useState, useEffect } from 'react';
import { Inspection, GeneratedReport } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { dataService } from '../../services/dataService';
import {
  buildReportModel,
  generateReportFiles,
  triggerFileDownload,
  STATUTORY_LEGAL_SAFETY_DISCLAIMER,
} from '../../services/reportGenerator';
import { Modal } from '../common/Modal';
import { StatusBadge } from '../common/StatusBadge';
import {
  FileText,
  Calendar,
  User,
  Package,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Printer,
  ShieldCheck,
  Tag,
  Download,
  FileDown,
  History,
  Sparkles,
} from 'lucide-react';

interface InspectionDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  inspection: Inspection | null;
}

export const InspectionDetailModal: React.FC<InspectionDetailModalProps> = ({
  isOpen,
  onClose,
  inspection,
}) => {
  const { user } = useAuth();
  const [existingReports, setExistingReports] = useState<GeneratedReport[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationToast, setGenerationToast] = useState<string | null>(null);

  // Load existing reports when modal opens
  useEffect(() => {
    if (!isOpen || !inspection) {
      setExistingReports([]);
      setGenerationToast(null);
      return;
    }
    async function loadReports() {
      try {
        const reps = await dataService.getReports(inspection!.inspection_id);
        setExistingReports(reps);
      } catch (e) {
        console.error('Failed to load reports:', e);
      }
    }
    loadReports();
  }, [isOpen, inspection]);

  if (!inspection) return null;

  const handleGenerateReport = async (): Promise<GeneratedReport | null> => {
    if (!user) return null;
    setIsGenerating(true);
    try {
      const newReportModel = buildReportModel(inspection, user, existingReports.length);
      const { pdfBlob, docxBlob } = await generateReportFiles(newReportModel);
      const savedReport = await dataService.saveReport(newReportModel, pdfBlob, docxBlob);
      const updatedList = [savedReport, ...existingReports];
      setExistingReports(updatedList);
      setGenerationToast(`Report Version ${savedReport.version} generated & archived.`);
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
    let r = targetReport || (existingReports.length > 0 ? existingReports[0] : null);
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

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Inspection Audit Record: ${inspection.inspection_id}`}
      subtitle="The Legal Metrology (Packaged Commodities) Rules, 2011"
      maxWidth="3xl"
    >
      <div id="printable-report" className="space-y-6 text-slate-800 text-xs">
        {/* Report Generation Toast */}
        {generationToast && (
          <div className="p-2.5 bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-semibold rounded flex items-center justify-between shadow-xs print:hidden animate-fade-in">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              <span>{generationToast}</span>
            </div>
            <span className="text-[10px] text-emerald-700 uppercase font-mono">Report Stored</span>
          </div>
        )}

        {/* Top Summary Header */}
        <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="font-mono text-sm font-bold text-slate-900">{inspection.inspection_id}</span>
              <StatusBadge status={inspection.status} size="sm" />
            </div>
            <p className="text-slate-600 font-medium">
              Commodity: <span className="text-slate-900 font-semibold">
                {inspection.commodity_identification?.product_name || inspection.product?.product_name || 'Packaged Commodity'}
              </span>
              {inspection.commodity_identification?.category && (
                <span className="ml-2 text-[10px] font-mono px-2 py-0.5 rounded bg-blue-50 text-[#004a99] border border-blue-200 font-bold">
                  {inspection.commodity_identification.category}
                </span>
              )}
            </p>
          </div>

          <div className="text-right sm:border-l sm:border-slate-200 sm:pl-4">
            <div className="text-[11px] text-slate-500 uppercase tracking-wider font-semibold">Statutory Compliance</div>
            <div className="text-2xl font-bold text-slate-900 mt-0.5">
              {inspection.compliance_score.toFixed(1)}%
            </div>
          </div>
        </div>

        {/* Commodity & Inspection Meta Information Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-3 bg-white border border-slate-200 rounded">
            <div className="flex items-center gap-1.5 text-slate-500 mb-1">
              <Calendar className="w-3.5 h-3.5 text-slate-400" />
              <span className="font-semibold uppercase text-[10px]">Date & Time</span>
            </div>
            <p className="font-medium text-slate-900 text-xs">
              {new Date(inspection.inspection_date).toLocaleString('en-IN', {
                dateStyle: 'medium',
                timeStyle: 'short'
              })}
            </p>
          </div>

          <div className="p-3 bg-white border border-slate-200 rounded">
            <div className="flex items-center gap-1.5 text-slate-500 mb-1">
              <User className="w-3.5 h-3.5 text-slate-400" />
              <span className="font-semibold uppercase text-[10px]">Authorized Officer</span>
            </div>
            <p className="font-medium text-slate-900 text-xs">
              {inspection.inspector_name || 'Senior Inspector'}
            </p>
          </div>

          <div className="p-3 bg-white border border-slate-200 rounded">
            <div className="flex items-center gap-1.5 text-slate-500 mb-1">
              <Package className="w-3.5 h-3.5 text-slate-400" />
              <span className="font-semibold uppercase text-[10px]">Packaging Type</span>
            </div>
            <p className="text-slate-900 text-xs font-semibold capitalize">
              {inspection.commodity_identification?.package_type || 'Packaged Commodity'}
            </p>
          </div>

          <div className="p-3 bg-white border border-slate-200 rounded">
            <div className="flex items-center gap-1.5 text-slate-500 mb-1">
              <ShieldCheck className="w-3.5 h-3.5 text-slate-400" />
              <span className="font-semibold uppercase text-[10px]">Trade Origin</span>
            </div>
            <p className="text-slate-900 text-xs font-semibold">
              {inspection.commodity_identification?.is_imported ? 'Imported (Rule 6(1)(b))' : 'Domestic (Rule 6(1)(a))'}
            </p>
          </div>
        </div>

        {/* Deterministic Legal Rules Evaluation Table */}
        {inspection.evaluation_results && inspection.evaluation_results.length > 0 && (
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 flex items-center justify-between">
              <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wider flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#004a99]" />
                Legal Metrology Rules Compliance Evaluation ({inspection.evaluation_results.length} Rules)
              </h4>
              <span className="text-[10px] font-mono text-[#004a99] font-bold">
                Act 2009 & Rules 2011
              </span>
            </div>

            <div className="divide-y divide-slate-100 bg-white">
              {inspection.evaluation_results.map((ev) => (
                <div key={ev.id} className="p-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-50">
                  <div className="space-y-0.5 max-w-xl">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] font-bold text-slate-800 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
                        {ev.rule_id}
                      </span>
                      <span className="font-bold text-slate-900">{ev.rule_name}</span>
                      <span className="text-[10px] text-slate-400 font-mono">v{ev.rule_version}</span>
                    </div>
                    <p className="text-slate-600 text-[11px]">{ev.requirement}</p>
                    {ev.evidence_text && (
                      <p className="text-[10px] text-slate-500 italic">
                        Observed Evidence: &ldquo;{ev.evidence_text}&rdquo;
                      </p>
                    )}
                    <p className="text-slate-700 font-medium text-[11px]">{ev.reason}</p>
                    {ev.inspector_notes && (
                      <p className="text-blue-800 text-[10px] bg-blue-50 p-1 rounded font-medium">
                        Officer Observation: {ev.inspector_notes}
                      </p>
                    )}
                  </div>

                  <div className="flex-shrink-0 self-start sm:self-center">
                    {(ev.result === 'PASS' || ev.result === 'COMPLIANT') && (
                      <span className="inline-flex items-center gap-1 text-emerald-800 bg-emerald-50 border border-emerald-300 px-2 py-0.5 rounded text-[11px] font-bold">
                        <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                        {ev.result === 'COMPLIANT' ? 'COMPLIANT' : 'PASS'}
                      </span>
                    )}
                    {(ev.result === 'FAIL' || ev.result === 'NON_COMPLIANT') && (
                      <span className="inline-flex items-center gap-1 text-rose-800 bg-rose-50 border border-rose-300 px-2 py-0.5 rounded text-[11px] font-bold">
                        <XCircle className="w-3 h-3 text-rose-600" />
                        {ev.result === 'NON_COMPLIANT' ? 'VIOLATION' : 'FAIL'}
                      </span>
                    )}
                    {ev.result === 'NOT_OBSERVED' && (
                      <span className="inline-flex items-center gap-1 text-amber-800 bg-amber-50 border border-amber-300 px-2 py-0.5 rounded text-[11px] font-bold">
                        <AlertTriangle className="w-3 h-3 text-amber-600" />
                        NOT OBSERVED
                      </span>
                    )}
                    {ev.result === 'UNCLEAR' && (
                      <span className="inline-flex items-center gap-1 text-orange-800 bg-orange-50 border border-orange-300 px-2 py-0.5 rounded text-[11px] font-bold">
                        UNCLEAR
                      </span>
                    )}
                    {ev.result === 'EXEMPT' && (
                      <span className="inline-flex items-center gap-1 text-slate-700 bg-slate-100 border border-slate-300 px-2 py-0.5 rounded text-[11px] font-bold">
                        EXEMPT
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Product Legal Declarations Reference */}
        {inspection.product && (
          <div className="p-4 bg-white border border-slate-200 rounded-lg">
            <div className="flex items-center justify-between pb-2 mb-3 border-b border-slate-100">
              <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wider flex items-center gap-2">
                <Tag className="w-3.5 h-3.5 text-slate-500" />
                Statutory Product Specification (Database Record)
              </h4>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-600 font-semibold">
                {inspection.product.verification_status.toUpperCase()}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-y-2 gap-x-4 text-xs">
              <div>
                <span className="text-slate-500 block">Manufacturer / Packer:</span>
                <span className="font-medium text-slate-800">{inspection.product.manufacturer}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Declared Net Quantity:</span>
                <span className="font-medium text-slate-800">{inspection.product.net_quantity} {inspection.product.unit}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Maximum Retail Price (MRP):</span>
                <span className="font-medium text-slate-800">₹{inspection.product.mrp.toFixed(2)} (incl. of all taxes)</span>
              </div>
              <div>
                <span className="text-slate-500 block">Consumer Care Helpline:</span>
                <span className="font-medium text-slate-800">{inspection.product.consumer_care}</span>
              </div>
            </div>
          </div>
        )}

        {/* AI Label Extraction Findings (If Analyzed) */}
        {inspection.extraction_result && (
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 flex items-center justify-between">
              <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wider flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#004a99]" />
                Vision OCR Structured Declarations ({inspection.extraction_result.fields.length})
              </h4>
              <span className="text-[10px] font-mono text-[#004a99] font-bold">
                Model: {inspection.extraction_result.model_used}
              </span>
            </div>

            <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 bg-white">
              {inspection.extraction_result.fields.map((field) => (
                <div key={field.field_key} className="p-2.5 text-xs flex items-center justify-between gap-2 hover:bg-slate-50">
                  <div>
                    <span className="font-bold text-slate-800">{field.field_name}: </span>
                    <span className="text-slate-900 font-mono">
                      {field.value !== null ? String(field.value) : <em className="text-slate-400">Not observed</em>}
                    </span>
                    {field.evidence_text && (
                      <span className="text-[10px] text-slate-500 block italic">
                        &ldquo;{field.evidence_text}&rdquo; ({field.source_image_type})
                      </span>
                    )}
                  </div>
                  <span className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded ${
                    field.status === 'clearly_detected' ? 'bg-emerald-50 text-emerald-700' :
                    field.status === 'partially_detected' ? 'bg-amber-50 text-amber-700' :
                    field.status === 'unclear' ? 'bg-orange-50 text-orange-700' : 'bg-slate-100 text-slate-500'
                  }`}>
                    {field.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Captured Images Strip */}
        {inspection.images && inspection.images.length > 0 && (
          <div className="p-3 bg-white border border-slate-200 rounded-lg">
            <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wider mb-2">
              Captured Packaging Assets ({inspection.images.length})
            </h4>
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {inspection.images.map((img) => (
                <div key={img.id} className="relative w-16 h-16 rounded border border-slate-200 overflow-hidden flex-shrink-0 bg-slate-900">
                  <img src={img.image_url} alt={img.image_type} className="w-full h-full object-cover" />
                  <span className="absolute bottom-0 inset-x-0 bg-black/75 text-white text-[8px] font-mono text-center uppercase truncate">
                    {img.image_type}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Compliance Findings Breakdown Table */}
        <div className="border border-slate-200 rounded-lg overflow-hidden">
          <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200">
            <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wider">
              Mandatory Legal Metrology Declarations Check (Rule 6)
            </h4>
          </div>

          <div className="divide-y divide-slate-100">
            {inspection.findings && inspection.findings.length > 0 ? (
              inspection.findings.map((f, idx) => (
                <div key={idx} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-50/50">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] font-bold text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded">
                        {f.rule_id}
                      </span>
                      <span className="font-semibold text-slate-900">{f.rule_name}</span>
                    </div>
                    <p className="text-slate-600 text-[11px]">
                      <span className="text-slate-400">Detected: </span>
                      {f.detected_value || 'Detected from label scan'}
                    </p>
                    <p className="text-slate-500 text-[11px]">
                      <span className="text-slate-400">Notes: </span>
                      {f.remarks}
                    </p>
                  </div>

                  <div className="flex-shrink-0">
                    {f.status === 'compliant' && (
                      <span className="inline-flex items-center gap-1 text-emerald-800 bg-emerald-50 border border-emerald-300 px-2 py-0.5 rounded text-[11px] font-medium">
                        <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                        Pass
                      </span>
                    )}
                    {f.status === 'warning' && (
                      <span className="inline-flex items-center gap-1 text-amber-800 bg-amber-50 border border-amber-300 px-2 py-0.5 rounded text-[11px] font-medium">
                        <AlertTriangle className="w-3 h-3 text-amber-600" />
                        Needs Review
                      </span>
                    )}
                    {f.status === 'non_compliant' && (
                      <span className="inline-flex items-center gap-1 text-rose-800 bg-rose-50 border border-rose-300 px-2 py-0.5 rounded text-[11px] font-medium">
                        <XCircle className="w-3 h-3 text-rose-600" />
                        Violation
                      </span>
                    )}
                  </div>
                </div>
              ))
            ) : (
              <div className="p-4 text-center text-slate-500 text-xs">
                No individual rule exceptions logged. Overall status evaluated as {inspection.status}.
              </div>
            )}
          </div>
        </div>

        {/* Officer Field Notes */}
        <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg">
          <h4 className="font-bold text-slate-900 text-xs uppercase tracking-wider mb-1">
            Inspector Field Observations & Legal Remarks
          </h4>
          <p className="text-slate-700 leading-relaxed text-xs">
            {inspection.notes || 'Routine packaged commodity compliance inspection conducted in accordance with the Legal Metrology Act, 2009 and Packaged Commodities Rules, 2011.'}
          </p>
        </div>

        {/* Report Version History */}
        {existingReports.length > 0 && (
          <div className="bg-slate-50 border border-slate-200 rounded p-3 text-xs space-y-2 print:hidden">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 font-bold text-slate-800 uppercase tracking-wider text-[11px]">
                <History className="w-3.5 h-3.5 text-[#004a99]" />
                <span>Archived Report Versions ({existingReports.length})</span>
              </div>
              <span className="text-[10px] text-slate-500 italic">
                Each version is immutably archived
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {existingReports.map((rep) => (
                <div
                  key={rep.id}
                  className="flex items-center gap-2 px-2.5 py-1 rounded border bg-white border-slate-200 text-[11px] font-mono text-slate-600 hover:bg-white"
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

        {/* Modal Action Buttons */}
        <div className="flex items-center justify-between pt-2 border-t border-slate-200 print:hidden">
          <span className="text-[11px] text-slate-400 font-mono">Official Document • Legal Metrology Directorate</span>
          <div className="flex items-center gap-2 flex-wrap">
            {/* Generate / New Version */}
            <button
              id="btn-generate-report"
              type="button"
              onClick={handleGenerateReport}
              disabled={isGenerating}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#004a99] bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded shadow-2xs transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{isGenerating ? 'Archiving...' : existingReports.length > 0 ? '+ New Version' : 'Generate Report'}</span>
            </button>

            {/* Download PDF */}
            <button
              id="btn-download-pdf"
              type="button"
              onClick={() => handleDownloadFormat('pdf')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded shadow-2xs"
              title="Download Fixed Submission-Ready PDF"
            >
              <Download className="w-3.5 h-3.5 text-rose-600" />
              PDF
            </button>

            {/* Download DOCX */}
            <button
              id="btn-download-docx"
              type="button"
              onClick={() => handleDownloadFormat('docx')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded shadow-2xs"
              title="Download Editable Word (DOCX) Format"
            >
              <FileDown className="w-3.5 h-3.5 text-blue-600" />
              DOCX
            </button>

            {/* Print */}
            <button
              id="btn-print-inspection-report"
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded shadow-2xs"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>

            {/* Close */}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 text-xs font-semibold text-white bg-[#004a99] hover:bg-[#003d80] active:bg-[#002b5c] rounded shadow-xs"
            >
              Close Record
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
};
