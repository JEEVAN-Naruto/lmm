import React, { useState, useEffect } from 'react';
import {
  InspectionImage,
  LabelExtractionResult,
  Product,
  ExtractedDeclarationField,
  FieldObservationStatus,
  ImageType,
} from '../../types';
import { aiService } from '../../services/aiService';
import { dataService } from '../../services/dataService';
import { applyReview, fieldsNeedingReview } from '../../services/reviewPolicy';
import { FieldReviewPanel, type ReviewDecision } from './FieldReviewPanel';
import { LoadingSpinner } from '../common/LoadingSpinner';
import {
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  HelpCircle,
  Eye,
  RefreshCw,
  Copy,
  Check,
  ShieldCheck,
  FileText,
  Layers,
  ArrowRight,
  ArrowLeft,
  Search,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  Save,
  Tag,
  Scale,
  Building2,
  Calendar,
  Barcode,
  PhoneCall,
  Globe,
  PackageCheck,
  Cpu,
  BadgeCheck
} from 'lucide-react';

interface AiAnalysisViewProps {
  inspectionId: string;
  images: InspectionImage[];
  product: Product;
  existingResult?: LabelExtractionResult | null;
  onAnalysisComplete: (result: LabelExtractionResult) => void;
  onBackToCapture: () => void;
  onProceedToCompliance: () => void;
  onSaveDraftAndExit: () => void;
  officer: { id: string; name: string };
}

export const AiAnalysisView: React.FC<AiAnalysisViewProps> = ({
  inspectionId,
  images,
  product,
  existingResult,
  onAnalysisComplete,
  onBackToCapture,
  onProceedToCompliance,
  onSaveDraftAndExit,
  officer,
}) => {
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [progressStage, setProgressStage] = useState<string>('');
  const [progressPercent, setProgressPercent] = useState<number>(0);
  const [extractionResult, setExtractionResult] = useState<LabelExtractionResult | null>(existingResult || null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Active Tab: 'declarations' | 'raw_ocr' | 'evidence_map'
  const [activeTab, setActiveTab] = useState<'review' | 'declarations' | 'raw_ocr' | 'evidence_map'>('review');

  // Filter for Status
  const [statusFilter, setStatusFilter] = useState<FieldObservationStatus | 'all'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchFilter, setSearchFilter] = useState<string>('');

  // Selected Image for Lightbox preview
  const [previewImage, setPreviewImage] = useState<InspectionImage | null>(null);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);

  // Expanded categories state
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({
    'Product Identity': true,
    'Quantity': true,
    'Pricing': true,
    'Manufacturer': true,
    'Dates & Batch': true,
    'Identification & Codes': true,
    'FSSAI Food Labelling': true,
  });

  // Automatically start analysis if no existing result OR if image count changed
  useEffect(() => {
    const countMismatch =
      existingResult && typeof existingResult.images_analyzed_count === 'number'
        ? existingResult.images_analyzed_count !== images.length
        : false;
    if (images.length > 0 && !isAnalyzing && ((!existingResult && !extractionResult) || countMismatch)) {
      runAnalysis();
    }
  }, [existingResult, images.length]);

  const accept = async (result: LabelExtractionResult) => {
    setExtractionResult(result);
    await dataService.saveInspectionExtraction(inspectionId, result);
    await dataService.recordAudit(inspectionId, 'EXTRACTED', officer.id, aiService.auditSummary(result));
    onAnalysisComplete(result);
  };

  const handleDecision = async (fieldKey: string, d: ReviewDecision) => {
    if (!extractionResult) return;
    const before = extractionResult.fields.find((x) => x.field_key === fieldKey);
    const review = {
      action: d.action,
      reason_code: d.reason_code,
      reviewer_id: officer.id,
      reviewer_name: officer.name,
      reviewed_at: new Date().toISOString(),
    };
    const next = { ...extractionResult, fields: applyReview(extractionResult.fields, fieldKey, review, d.value) };
    setExtractionResult(next);
    onAnalysisComplete(next);
    await dataService.updateInspection(inspectionId, { extraction_result: next });
    await dataService.recordAudit(inspectionId, 'FIELD_REVIEWED', officer.id, {
      field: fieldKey,
      action: d.action,
      reason_code: d.reason_code ?? null,
      machine_value: before?.review ? before.review.previous_value : (before?.value ?? null),
      machine_confidence: before?.confidence ?? null,
      officer_value: d.action === 'corrected' ? d.value! : null,
    });
  };

  const runAnalysis = async () => {
    if (images.length === 0) return;
    setIsAnalyzing(true);
    setErrorMessage(null);
    setProgressStage('Checking photo quality...');
    setProgressPercent(10);

    try {
      const result = await aiService.analyzeInspectionLabels(
        inspectionId,
        images,
        (stage, pct) => {
          setProgressStage(stage);
          setProgressPercent(pct);
        }
      );

      await accept(result);
    } catch (err: any) {
      console.error('Analysis failed:', err);
      setErrorMessage(err.message || 'Failed to complete label analysis. Please try again.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const runOfflineOcrNow = async () => {
    if (images.length === 0) return;
    setIsAnalyzing(true);
    setErrorMessage(null);
    setProgressStage('Starting 100% Offline On-Device OCR Engine...');
    setProgressPercent(12);
    try {
      const result = await aiService.runOfflineAnalysis(inspectionId, images, (stage, pct) => {
        setProgressStage(stage);
        setProgressPercent(pct);
      });
      await accept(result);
    } catch (err: any) {
      console.error('Offline OCR failed:', err);
      setErrorMessage(err.message || 'Offline On-Device OCR failed.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleCopyText = (text: string, idx: number) => {
    navigator.clipboard.writeText(text);
    setCopiedIndex(idx);
    setTimeout(() => setCopiedIndex(null), 2000);
  };

  const toggleCategory = (cat: string) => {
    setExpandedCategories((prev) => ({
      ...prev,
      [cat]: prev[cat] === undefined ? false : !prev[cat],
    }));
  };

  // Helper to render Status Badge for Fields
  const renderStatusBadge = (status: FieldObservationStatus) => {
    switch (status) {
      case 'clearly_detected':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
            Clearly Detected
          </span>
        );
      case 'partially_detected':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
            <AlertTriangle className="w-3 h-3 text-amber-600" />
            Partially Detected
          </span>
        );
      case 'unclear':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-orange-50 text-orange-700 border border-orange-200">
            <HelpCircle className="w-3 h-3 text-orange-600" />
            Unclear / Unreadable
          </span>
        );
      case 'not_observed':
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
            <AlertCircle className="w-3 h-3 text-slate-400" />
            Not Observed
          </span>
        );
    }
  };

  // Category Icon Map
  const getCategoryIcon = (category: string) => {
    switch (category) {
      case 'Product Identity':
        return <Tag className="w-4 h-4 text-blue-600" />;
      case 'Quantity':
        return <Scale className="w-4 h-4 text-emerald-600" />;
      case 'Pricing':
        return <PackageCheck className="w-4 h-4 text-purple-600" />;
      case 'Manufacturer':
      case 'Packer':
      case 'Importer':
        return <Building2 className="w-4 h-4 text-indigo-600" />;
      case 'Country of Origin':
        return <Globe className="w-4 h-4 text-amber-600" />;
      case 'Consumer Care':
        return <PhoneCall className="w-4 h-4 text-teal-600" />;
      case 'Dates & Batch':
        return <Calendar className="w-4 h-4 text-rose-600" />;
      case 'Identification & Codes':
        return <Barcode className="w-4 h-4 text-slate-700" />;
      case 'FSSAI Food Labelling':
      case 'FSSAI Food Safety Labelling':
        return <BadgeCheck className="w-4 h-4 text-teal-600" />;
      default:
        return <FileText className="w-4 h-4 text-slate-600" />;
    }
  };

  // Filter fields
  const fields = extractionResult?.fields || [];
  const categories = Array.from(new Set(fields.map((f) => f.category)));

  const filteredFields = fields.filter((f) => {
    if (statusFilter !== 'all' && f.status !== statusFilter) return false;
    if (categoryFilter !== 'all' && f.category !== categoryFilter) return false;
    if (searchFilter) {
      const q = searchFilter.toLowerCase();
      const nameMatch = f.field_name.toLowerCase().includes(q);
      const valMatch = String(f.value || '').toLowerCase().includes(q);
      const evMatch = String(f.evidence_text || '').toLowerCase().includes(q);
      if (!nameMatch && !valMatch && !evMatch) return false;
    }
    return true;
  });

  // Group filtered fields by category
  const groupedFields: Record<string, ExtractedDeclarationField[]> = {};
  for (const field of filteredFields) {
    if (!groupedFields[field.category]) {
      groupedFields[field.category] = [];
    }
    groupedFields[field.category].push(field);
  }

  // Count metrics
  const detectedCount = fields.filter((f) => f.status === 'clearly_detected').length;
  const partialCount = fields.filter((f) => f.status === 'partially_detected').length;
  const unclearCount = fields.filter((f) => f.status === 'unclear').length;
  const notObservedCount = fields.filter((f) => f.status === 'not_observed').length;

  return (
    <div id="ai-analysis-view" className="space-y-6">
      {/* Top Header & Context Card */}
      <div className="bg-white border border-slate-200 rounded p-4 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <span className="text-[10px] font-bold uppercase tracking-wider font-mono px-2 py-0.5 bg-blue-50 border border-blue-200 text-[#004a99] rounded">
              {inspectionId}
            </span>
            <span className="text-xs font-semibold text-slate-700 bg-slate-100 px-2 py-0.5 rounded border border-slate-200 flex items-center gap-1">
              <Cpu className="w-3 h-3 text-[#004a99]" />
              {extractionResult?.model_used === 'tesseract-wasm-offline'
                ? '100% Offline On-Device OCR'
                : 'Cloud + Offline Vision OCR'}
            </span>
            <span className="text-xs text-slate-500 font-mono font-bold">
              {images.length} Image Face(s)
            </span>
            {!isAnalyzing && images.length > 0 && (
              <button
                type="button"
                onClick={runOfflineOcrNow}
                className="px-2 py-0.5 bg-[#FFE14D] hover:bg-[#ffd426] text-[#111111] border border-[#111111] rounded text-[10px] font-mono font-bold uppercase"
                title="Scan all photos 100% offline on this device using local Tesseract WASM"
              >
                Scan Offline (On-Device)
              </button>
            )}
          </div>
          <h2 className="text-base font-bold text-slate-900">
            {product.product_name}
          </h2>
          <p className="text-xs text-slate-500">
            Target: <span className="font-semibold text-slate-700">{product.brand}</span> ({product.category}) • Barcode GTIN: <span className="font-mono text-slate-700">{product.barcode}</span>
          </p>
        </div>

        {/* Thumbnail Strip */}
        <div className="flex items-center gap-2 overflow-x-auto py-1">
          {images.map((img) => (
            <div
              key={img.id}
              onClick={() => setPreviewImage(img)}
              className="relative w-12 h-12 rounded border border-slate-200 overflow-hidden cursor-pointer hover:ring-2 hover:ring-[#004a99] transition-all flex-shrink-0 bg-slate-900 group"
              title={`View ${img.image_type}`}
            >
              <img
                src={img.image_url}
                alt={img.image_type}
                className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-200"
              />
              <span className="absolute bottom-0 inset-x-0 bg-black/75 text-white text-[8px] font-mono text-center uppercase tracking-tighter truncate px-0.5">
                {img.image_type}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* No Images Alert Condition */}
      {images.length === 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-amber-100 flex items-center justify-center mx-auto text-amber-700">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900">No inspection images available</h3>
            <p className="text-xs text-slate-600 mt-1 max-w-md mx-auto">
              Capture or upload at least one product-label image before starting the AI analysis pipeline.
            </p>
          </div>
          <button
            type="button"
            onClick={onBackToCapture}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#004a99] text-white text-xs font-bold rounded shadow-xs hover:bg-[#003d80]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Capture Label (Step 2)</span>
          </button>
        </div>
      )}

      {/* Analyzing Progress State */}
      {isAnalyzing && (
        <div className="bg-white border border-slate-200 rounded p-8 shadow-xs text-center space-y-6">
          <div className="max-w-md mx-auto space-y-4">
            <div className="w-14 h-14 rounded-full bg-blue-50 border border-blue-200 flex items-center justify-center mx-auto text-[#004a99] animate-pulse">
              <Sparkles className="w-7 h-7" />
            </div>

            <div>
              <span className="text-[11px] font-mono uppercase font-bold text-[#004a99] tracking-wider">
                Step 3: reading the label
              </span>
              <h3 className="text-base font-bold text-slate-900 mt-1">
                Analyzing Packaged Commodity Label
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                {progressStage || 'Transcribing visible packaging text...'}
              </p>
            </div>

            {/* Authentic Progress Meter */}
            <div className="space-y-1.5">
              <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden border border-slate-200">
                <div
                  className="h-full bg-[#004a99] transition-all duration-300 ease-out"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
              <div className="flex justify-between text-[10px] font-mono text-slate-400">
                <span>Phase Progress</span>
                <span>{progressPercent}%</span>
              </div>
            </div>

            {/* Sequential Steps Indicator */}
            <div className="grid grid-cols-3 gap-2 text-left pt-2 border-t border-slate-100">
              <div className={`p-2 rounded text-[11px] ${progressPercent >= 20 ? 'bg-blue-50 text-blue-900 font-medium' : 'text-slate-400'}`}>
                1. Image Prep
              </div>
              <div className={`p-2 rounded text-[11px] ${progressPercent >= 50 ? 'bg-blue-50 text-blue-900 font-medium' : 'text-slate-400'}`}>
                2. Vision OCR
              </div>
              <div className={`p-2 rounded text-[11px] ${progressPercent >= 80 ? 'bg-blue-50 text-blue-900 font-medium' : 'text-slate-400'}`}>
                3. Structuring
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Error Message with Retry */}
      {errorMessage && !isAnalyzing && (
        <div className="bg-red-50 border border-red-200 rounded p-5 text-red-900 space-y-4">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h4 className="font-bold text-sm text-red-900">Label Analysis Encountered an Error</h4>
              <p className="text-xs text-red-700 leading-relaxed">{errorMessage}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={runAnalysis}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-red-700 hover:bg-red-800 text-white text-xs font-bold rounded shadow-xs"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Try Again</span>
            </button>
            <button
              type="button"
              onClick={runOfflineOcrNow}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#FFE14D] hover:bg-[#ffd426] text-[#111111] border-2 border-[#111111] text-xs font-bold rounded shadow-[2px_2px_0_#111111]"
            >
              <Cpu className="w-3.5 h-3.5" />
              <span>Run 100% Offline On-Device OCR</span>
            </button>
            <button
              type="button"
              onClick={onBackToCapture}
              className="px-3 py-2 bg-white hover:bg-red-100 text-red-800 border border-red-300 text-xs font-semibold rounded"
            >
              Back to Capture
            </button>
          </div>
        </div>
      )}

      {/* Analysis Completed View */}
      {extractionResult && !isAnalyzing && (
        <div className="space-y-6">
          {/* Statutory Role & Separation Notice */}
          <div className="bg-slate-50 border border-slate-200 rounded p-3.5 text-xs text-slate-700 flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-[#004a99] flex-shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <span className="font-bold text-slate-900">Empirical Label Extraction Overview:</span>
              <p className="text-[11px] text-slate-600">
                The reader ({extractionResult.model_used}) only transcribed what is printed on the {extractionResult.images_analyzed_count} uploaded image face(s).
                <strong> Legal Metrology &amp; FSSAI statutory rule compliance will be verified in Step 4 by the deterministic rules engine.</strong>
              </p>
            </div>
          </div>

          {/* Conflict Detected Alert Banner */}
          {extractionResult.conflict_detected && (
            <div className="bg-amber-50 border border-amber-300 rounded p-4 text-amber-900 space-y-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-700" />
                <h4 className="font-bold text-xs uppercase tracking-wider text-amber-900">
                  Cross-Image Contradiction Detected (Needs Officer Review)
                </h4>
              </div>
              <ul className="list-disc list-inside text-xs text-amber-800 space-y-1 pl-1">
                {extractionResult.conflicts_summary && extractionResult.conflicts_summary.length > 0 ? (
                  extractionResult.conflicts_summary.map((c, i) => <li key={i}>{c}</li>)
                ) : (
                  <li>Contradictory values observed between different label faces. Both values are preserved.</li>
                )}
              </ul>
              <p className="text-[11px] text-amber-700 italic">
                Note: The AI did not silently choose a value. Both observations are preserved for officer review in Step 4.
              </p>
            </div>
          )}

          {/* Metric Dashboard Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200 rounded p-3 shadow-2xs">
              <span className="text-[10px] font-bold uppercase text-slate-500 block">Overall Readability</span>
              <div className="flex items-center gap-1.5 mt-1">
                <span className={`w-2.5 h-2.5 rounded-full ${
                  extractionResult.overall_readability === 'high' ? 'bg-emerald-500' :
                  extractionResult.overall_readability === 'medium' ? 'bg-amber-500' : 'bg-red-500'
                }`} />
                <span className="text-sm font-bold capitalize text-slate-900">
                  {extractionResult.overall_readability}
                </span>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded p-3 shadow-2xs">
              <span className="text-[10px] font-bold uppercase text-slate-500 block">Clearly Detected</span>
              <span className="text-sm font-bold text-emerald-700 mt-1 block">
                {detectedCount} <span className="text-xs font-normal text-slate-500">/ {fields.length} declarations</span>
              </span>
            </div>

            <div className="bg-white border border-slate-200 rounded p-3 shadow-2xs">
              <span className="text-[10px] font-bold uppercase text-slate-500 block">Not Observed</span>
              <span className="text-sm font-bold text-slate-700 mt-1 block">
                {notObservedCount} <span className="text-xs font-normal text-slate-500">declarations</span>
              </span>
            </div>

            <div className="bg-white border border-slate-200 rounded p-3 shadow-2xs">
              <span className="text-[10px] font-bold uppercase text-slate-500 block">Vision OCR Model</span>
              <span className="text-xs font-mono font-bold text-[#004a99] mt-1 block truncate">
                {extractionResult.model_used}
              </span>
            </div>
          </div>

          {/* Tab Navigation Header */}
          <div className="bg-white border border-slate-200 rounded shadow-xs overflow-hidden">
            <div className="flex flex-wrap border-b border-slate-200 bg-slate-50/70">
              <button
                type="button"
                onClick={() => setActiveTab('review')}
                className={`flex items-center gap-2 px-4 py-3 text-xs font-bold border-b-2 transition-colors ${
                  activeTab === 'review'
                    ? 'border-[#004a99] text-[#004a99] bg-white'
                    : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-100/60'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>
                  Officer Review ({fieldsNeedingReview(fields, extractionResult.commodity_identification?.category).length})
                </span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('declarations')}
                className={`flex items-center gap-2 px-4 py-3 text-xs font-bold border-b-2 transition-colors ${
                  activeTab === 'declarations'
                    ? 'border-[#004a99] text-[#004a99] bg-white'
                    : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-100/60'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Structured Declarations ({fields.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('raw_ocr')}
                className={`flex items-center gap-2 px-4 py-3 text-xs font-bold border-b-2 transition-colors ${
                  activeTab === 'raw_ocr'
                    ? 'border-[#004a99] text-[#004a99] bg-white'
                    : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-100/60'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Raw OCR Transcripts ({extractionResult.raw_ocr?.length || 0})</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('evidence_map')}
                className={`flex items-center gap-2 px-4 py-3 text-xs font-bold border-b-2 transition-colors ${
                  activeTab === 'evidence_map'
                    ? 'border-[#004a99] text-[#004a99] bg-white'
                    : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-100/60'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Evidence & Image Linkage</span>
              </button>
            </div>

            {/* ========================================================================= */}
            {/* TAB 1: STRUCTURED DECLARATIONS */}
            {/* ========================================================================= */}
            {activeTab === 'review' && (
              <FieldReviewPanel result={extractionResult} images={images} onDecide={handleDecision} />
            )}

            {activeTab === 'declarations' && (
              <div className="p-4 space-y-4">
                {/* Search & Filter Controls */}
                <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  {/* Search Input */}
                  <div className="relative w-full sm:w-64">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5 pointer-events-none" />
                    <input
                      type="text"
                      value={searchFilter}
                      onChange={(e) => setSearchFilter(e.target.value)}
                      placeholder="Filter declarations or text..."
                      className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-hidden focus:ring-1 focus:ring-[#004a99]"
                    />
                  </div>

                  {/* Status Filter Chips */}
                  <div className="flex items-center gap-1.5 flex-wrap w-full sm:w-auto text-[11px]">
                    <span className="text-slate-400 font-mono text-[10px] mr-1">Status:</span>
                    <button
                      type="button"
                      onClick={() => setStatusFilter('all')}
                      className={`px-2 py-0.5 rounded font-semibold ${
                        statusFilter === 'all'
                          ? 'bg-[#004a99] text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      All ({fields.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setStatusFilter('clearly_detected')}
                      className={`px-2 py-0.5 rounded font-semibold ${
                        statusFilter === 'clearly_detected'
                          ? 'bg-emerald-700 text-white'
                          : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                      }`}
                    >
                      Clearly Detected ({detectedCount})
                    </button>
                    {partialCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setStatusFilter('partially_detected')}
                        className={`px-2 py-0.5 rounded font-semibold ${
                          statusFilter === 'partially_detected'
                            ? 'bg-amber-600 text-white'
                            : 'bg-amber-50 text-amber-800 hover:bg-amber-100'
                        }`}
                      >
                        Partial ({partialCount})
                      </button>
                    )}
                    {unclearCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setStatusFilter('unclear')}
                        className={`px-2 py-0.5 rounded font-semibold ${
                          statusFilter === 'unclear'
                            ? 'bg-orange-600 text-white'
                            : 'bg-orange-50 text-orange-800 hover:bg-orange-100'
                        }`}
                      >
                        Unclear ({unclearCount})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setStatusFilter('not_observed')}
                      className={`px-2 py-0.5 rounded font-semibold ${
                        statusFilter === 'not_observed'
                          ? 'bg-slate-700 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      Not Observed ({notObservedCount})
                    </button>
                  </div>
                </div>

                {/* Categorized Declaration Groups */}
                {Object.keys(groupedFields).length === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-500">
                    No declaration fields match the current filter criteria.
                  </div>
                ) : (
                  <div className="space-y-4">
                    {Object.entries(groupedFields).map(([category, catFields]) => {
                      const isExpanded = expandedCategories[category] !== false;
                      return (
                        <div
                          key={category}
                          className="border border-slate-200 rounded overflow-hidden shadow-2xs"
                        >
                          {/* Category Header Bar */}
                          <div
                            onClick={() => toggleCategory(category)}
                            className="bg-slate-50 p-3 flex items-center justify-between cursor-pointer select-none hover:bg-slate-100/80 transition-colors"
                          >
                            <div className="flex items-center gap-2">
                              {getCategoryIcon(category)}
                              <span className="font-bold text-xs text-slate-900 uppercase tracking-wider">
                                {category}
                              </span>
                              <span className="text-[10px] font-mono text-slate-500 bg-slate-200/70 px-1.5 py-0.2 rounded-full">
                                {catFields.length}
                              </span>
                            </div>

                            <div className="flex items-center gap-2">
                              <span className="text-[11px] text-slate-400">
                                {catFields.filter((f) => f.status === 'clearly_detected').length} detected
                              </span>
                              {isExpanded ? (
                                <ChevronUp className="w-4 h-4 text-slate-500" />
                              ) : (
                                <ChevronDown className="w-4 h-4 text-slate-500" />
                              )}
                            </div>
                          </div>

                          {/* Category Fields Table / Items */}
                          {isExpanded && (
                            <div className="divide-y divide-slate-100 bg-white">
                              {catFields.map((field) => (
                                <div
                                  key={field.field_key}
                                  className="p-3.5 hover:bg-slate-50/50 transition-colors text-xs space-y-2"
                                >
                                  {/* Field Title & Status Row */}
                                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                                    <div className="flex items-center gap-2">
                                      <span className="font-bold text-slate-900">
                                        {field.field_name}
                                      </span>
                                      <span className="text-[10px] font-mono text-slate-400">
                                        ({field.field_key})
                                      </span>
                                    </div>

                                    <div className="flex items-center gap-2">
                                      {renderStatusBadge(field.status)}
                                      {field.status !== 'not_observed' && (
                                        <span className="text-[10px] font-mono text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                                          {(field.confidence * 100).toFixed(0)}% conf
                                        </span>
                                      )}
                                    </div>
                                  </div>

                                  {/* Extracted Value Display */}
                                  <div className="bg-slate-50/80 p-2.5 rounded border border-slate-200/70 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                                    <div className="space-y-1">
                                      <span className="text-[10px] uppercase font-bold text-slate-400 block">
                                        Extracted Value:
                                      </span>
                                      {field.value !== null && field.value !== undefined ? (
                                        <div className="text-xs font-semibold text-slate-900 select-all font-mono">
                                          {String(field.value)}
                                        </div>
                                      ) : (
                                        <div className="text-xs italic text-slate-500">
                                          The AI did not observe this declaration in the supplied images.
                                          <span className="block text-[10px] text-slate-400 not-italic mt-0.5">
                                            (Empirical observation of provided images, not a final legal conclusion)
                                          </span>
                                        </div>
                                      )}
                                    </div>

                                    {/* Source Image Badge */}
                                    {field.source_image_type && field.status !== 'not_observed' && (
                                      <div className="flex-shrink-0 self-start sm:self-auto">
                                        <span className="inline-flex items-center gap-1 text-[10px] font-mono uppercase bg-blue-50 text-[#004a99] border border-blue-200 px-2 py-0.5 rounded">
                                          Face: {field.source_image_type}
                                        </span>
                                      </div>
                                    )}
                                  </div>

                                  {/* Verbatim Evidence Snippet Quote */}
                                  {field.evidence_text && (
                                    <div className="text-[11px] text-slate-600 pl-2 border-l-2 border-slate-300 italic flex items-center justify-between gap-2">
                                      <span>
                                        Evidence quote: &ldquo;{field.evidence_text}&rdquo;
                                      </span>
                                      {field.notes && (
                                        <span className="text-[10px] text-slate-400 not-italic">
                                          {field.notes}
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* ========================================================================= */}
            {/* TAB 2: RAW OCR TRANSCRIPTS */}
            {/* ========================================================================= */}
            {activeTab === 'raw_ocr' && (
              <div className="p-4 space-y-4">
                <div className="text-xs text-slate-500 pb-2 border-b border-slate-200">
                  Verbatim line-by-line OCR transcription generated by Groq / Qwen3 Vision OCR for each captured image face.
                </div>

                <div className="space-y-4">
                  {(extractionResult.raw_ocr || []).map((ocr, idx) => {
                    const matchedImage = images.find(
                      (i) => i.id === ocr.image_id || i.image_type === ocr.image_type
                    );
                    const isCopied = copiedIndex === idx;

                    return (
                      <div
                        key={idx}
                        className="bg-slate-50 border border-slate-200 rounded p-4 space-y-3"
                      >
                        <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold font-mono uppercase bg-[#004a99] text-white">
                              {ocr.image_type} Panel
                            </span>
                            <span className="text-xs font-semibold text-slate-700">
                              Image Face #{idx + 1}
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            {matchedImage && (
                              <button
                                type="button"
                                onClick={() => setPreviewImage(matchedImage)}
                                className="inline-flex items-center gap-1 text-xs text-[#004a99] hover:underline"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Inspect Image</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => handleCopyText(ocr.raw_text, idx)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 px-2 py-1 rounded"
                            >
                              {isCopied ? (
                                <>
                                  <Check className="w-3 h-3 text-emerald-600" />
                                  <span className="text-emerald-700">Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3 text-slate-500" />
                                  <span>Copy Text</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                          {/* Thumbnail preview on the left */}
                          {matchedImage && (
                            <div
                              onClick={() => setPreviewImage(matchedImage)}
                              className="md:col-span-3 h-36 bg-slate-900 rounded overflow-hidden cursor-pointer group relative"
                            >
                              <img
                                src={matchedImage.image_url}
                                alt={matchedImage.image_type}
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                              />
                              <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-xs font-bold">
                                View Full
                              </div>
                            </div>
                          )}

                          {/* Raw Transcription text block on the right */}
                          <div className={`${matchedImage ? 'md:col-span-9' : 'col-span-12'}`}>
                            <pre className="bg-white p-3.5 rounded border border-slate-300 font-mono text-xs text-slate-800 whitespace-pre-wrap leading-relaxed max-h-56 overflow-y-auto">
                              {ocr.raw_text || 'No text detected on this image face.'}
                            </pre>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* ========================================================================= */}
            {/* TAB 3: EVIDENCE & IMAGE LINKAGE */}
            {/* ========================================================================= */}
            {activeTab === 'evidence_map' && (
              <div className="p-4 space-y-4">
                <div className="text-xs text-slate-500 pb-2 border-b border-slate-200">
                  Multi-image provenance map showing which packaging faces provided evidentiary backing for each statutory declaration.
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {images.map((img) => {
                    const backedFields = fields.filter(
                      (f) => f.source_image_id === img.id || f.source_image_type === img.image_type
                    );

                    return (
                      <div
                        key={img.id}
                        className="bg-white border border-slate-200 rounded overflow-hidden shadow-2xs flex flex-col"
                      >
                        <div
                          onClick={() => setPreviewImage(img)}
                          className="h-36 bg-slate-900 relative cursor-pointer group"
                        >
                          <img
                            src={img.image_url}
                            alt={img.image_type}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                          />
                          <span className="absolute top-2 left-2 px-2 py-0.5 bg-black/80 text-white rounded text-[10px] font-mono font-bold uppercase">
                            {img.image_type}
                          </span>
                        </div>

                        <div className="p-3 bg-white flex-1 space-y-2">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-slate-900">
                              Evidentiary Source: {img.image_type}
                            </span>
                            <span className="text-[10px] font-mono bg-blue-50 text-[#004a99] px-1.5 py-0.5 rounded font-bold">
                              {backedFields.length} field(s)
                            </span>
                          </div>

                          <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                            {backedFields.length === 0 ? (
                              <p className="text-[11px] text-slate-400 italic">
                                No distinct statutory declarations isolated exclusively to this face.
                              </p>
                            ) : (
                              backedFields.map((bf) => (
                                <div
                                  key={bf.field_key}
                                  className="p-1.5 bg-slate-50 rounded border border-slate-200 text-[11px]"
                                >
                                  <div className="font-semibold text-slate-800 flex items-center justify-between">
                                    <span>{bf.field_name}</span>
                                    <span className="font-mono text-[9px] text-emerald-700">
                                      {(bf.confidence * 100).toFixed(0)}%
                                    </span>
                                  </div>
                                  {bf.evidence_text && (
                                    <p className="text-[10px] text-slate-500 italic truncate mt-0.5">
                                      &ldquo;{bf.evidence_text}&rdquo;
                                    </p>
                                  )}
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Bottom Workflow Action Bar */}
          <div className="bg-white border border-slate-200 rounded p-4 shadow-xs flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={runAnalysis}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded border border-slate-300 transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5 text-slate-500" />
                <span>Re-run AI Analysis</span>
              </button>

              <button
                type="button"
                onClick={onBackToCapture}
                className="px-3 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 rounded border border-slate-300"
              >
                ← Edit Captured Images
              </button>
            </div>

            <div className="flex items-center gap-3 w-full sm:w-auto">
              <button
                type="button"
                onClick={onSaveDraftAndExit}
                className="w-full sm:w-auto px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded"
              >
                Save & Exit
              </button>

              <button
                id="btn-proceed-compliance"
                type="button"
                onClick={onProceedToCompliance}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-2 bg-[#004a99] hover:bg-[#003d80] active:bg-[#002b5c] text-white font-bold text-xs rounded shadow-xs transition-colors"
              >
                <span>Proceed to Step 4 — Compliance</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Lightbox Modal for Image Inspection */}
      {previewImage && (
        <div className="fixed inset-0 z-50 bg-black/90 flex flex-col items-center justify-center p-4">
          <div className="w-full max-w-3xl flex items-center justify-between text-white pb-3">
            <div>
              <span className="text-xs font-mono uppercase text-slate-400">
                Inspection Image • {previewImage.image_type}
              </span>
              <h3 className="font-bold text-sm">{product.product_name}</h3>
            </div>
            <button
              type="button"
              onClick={() => setPreviewImage(null)}
              className="p-2 text-slate-300 hover:text-white rounded"
            >
              ✕ Close
            </button>
          </div>
          <div className="max-w-3xl max-h-[80vh] overflow-auto">
            <img
              src={previewImage.image_url}
              alt="Label inspect"
              className="max-w-full max-h-[75vh] object-contain rounded"
            />
          </div>
        </div>
      )}
    </div>
  );
};
