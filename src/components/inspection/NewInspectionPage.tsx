import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../../context/AuthContext';
import { dataService } from '../../services/dataService';
import { LegalMetrologyRulesEngine } from '../../services/rulesEngine';
import {
  Product,
  InspectionStatus,
  ImageType,
  InspectionImage,
  Inspection,
  LabelExtractionResult,
  ComplianceEvaluationResult,
  ComplianceSummary,
  CommodityIdentification,
  PremiseDetails,
  TamperChecklist,
} from '../../types';
import { describeCapture, sha256Hex } from '../../services/captureMetadata';
import { fieldsNeedingReview, TAMPER_CHECKS } from '../../services/reviewPolicy';
import { setActiveInspection } from '../../services/syncService';
import { canonicalJson } from '../../services/canonical';
import { PremiseForm } from './PremiseForm';
import { TamperChecklistForm } from './TamperChecklistForm';
import { StatusBadge } from '../common/StatusBadge';
import { LoadingSpinner } from '../common/LoadingSpinner';
import { CameraCaptureView, type BurstInfo } from './CameraCaptureView';
import { ImagePreviewModal } from './ImagePreviewModal';
import { checkImageQuality, ImageQualityResult } from './ImageQualityChecker';
import { AiAnalysisView } from './AiAnalysisView';
import { ComplianceEvaluationView } from './ComplianceEvaluationView';
import { InspectionReportView } from './InspectionReportView';
import {
  Search,
  Camera,
  Upload,
  ArrowRight,
  ArrowLeft,
  Info,
  CheckCircle2,
  Trash2,
  RefreshCw,
  Eye,
  FileCheck2,
  ShieldCheck,
  AlertCircle,
  Clock,
  Layers,
  Sparkles,
  Lock,
  Save,
  Cpu,
  Package,
  Plus
} from 'lucide-react';

interface NewInspectionPageProps {
  existingDraftId?: string | null;
  onInspectionCreated: () => void;
  onCancel: () => void;
}

export const NewInspectionPage: React.FC<NewInspectionPageProps> = ({
  existingDraftId,
  onInspectionCreated,
  onCancel,
}) => {
  const { user } = useAuth();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Workflow State: 1 = Product/Commodity, 2 = Capture Label, 3 = AI Analysis, 4 = Compliance, 5 = Report
  const [currentStep, setCurrentStep] = useState<number>(existingDraftId ? 2 : 1);
  const [isLoading, setIsLoading] = useState(true);

  // Products & Commodity Mode
  const [products, setProducts] = useState<Product[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [isGenericMode, setIsGenericMode] = useState(false);
  const [customCommodityName, setCustomCommodityName] = useState('Universal Packaged Commodity');
  const [customCategory, setCustomCategory] = useState('GENERAL');

  // Inspection Record State
  const [inspectionId, setInspectionId] = useState<string>('');
  const [currentInspection, setCurrentInspection] = useState<Inspection | null>(null);
  const [capturedImages, setCapturedImages] = useState<InspectionImage[]>([]);
  const [extractionResult, setExtractionResult] = useState<LabelExtractionResult | null>(null);
  const [commodityIdentification, setCommodityIdentification] = useState<CommodityIdentification | undefined>(undefined);
  const [evaluationResults, setEvaluationResults] = useState<ComplianceEvaluationResult[]>([]);
  const [complianceSummary, setComplianceSummary] = useState<ComplianceSummary>({
    inspection_id: '',
    total_rules: 0,
    passed: 0,
    failed: 0,
    not_observed: 0,
    unclear: 0,
    exempt: 0,
    manual_review: 0,
    overall_status: 'needs_review',
    generated_at: new Date().toISOString(),
  });

  const [premise, setPremise] = useState<PremiseDetails>({});
  const [tamper, setTamper] = useState<TamperChecklist>({ answers: {} });

  // Background sync must not process the inspection an officer is working on.
  useEffect(() => {
    setActiveInspection(inspectionId || null);
    return () => setActiveInspection(null);
  }, [inspectionId]);

  // Capture & Upload Flow State
  const [selectedImageType, setSelectedImageType] = useState<ImageType>('front');
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [replacingImageId, setReplacingImageId] = useState<string | null>(null);

  // Pending Image Preview State
  const [pendingFileOrBlob, setPendingFileOrBlob] = useState<Blob | File | null>(null);
  const [pendingPreviewUrl, setPendingPreviewUrl] = useState<string | null>(null);
  const [pendingQuality, setPendingQuality] = useState<ImageQualityResult | null>(null);
  const [isSavingImage, setIsSavingImage] = useState(false);

  // Full Screen Image Viewer Modal
  const [viewingImage, setViewingImage] = useState<InspectionImage | null>(null);
  const [draftSavedToast, setDraftSavedToast] = useState(false);

  // Load Products and optionally existing draft
  useEffect(() => {
    async function init() {
      setIsLoading(true);
      try {
        const prodList = await dataService.getProducts();
        setProducts(prodList);

        if (existingDraftId) {
          const draft = await dataService.getInspectionById(existingDraftId);
          if (draft) {
            setCurrentInspection(draft);
            setInspectionId(draft.inspection_id);
            setPremise(draft.premise ?? {});
            setTamper(draft.tamper_checklist ?? { answers: {} });
            if (draft.product) {
              setSelectedProduct(draft.product);
            } else if (draft.product_id) {
              const matched = prodList.find(p => p.id === draft.product_id);
              if (matched) setSelectedProduct(matched);
            }
            if (draft.images) {
              setCapturedImages(draft.images);
            }
            if (draft.extraction_result) {
              setExtractionResult(draft.extraction_result);
            }
            if (draft.commodity_identification) {
              setCommodityIdentification(draft.commodity_identification);
            }
            if (draft.evaluation_results && draft.evaluation_results.length > 0) {
              setEvaluationResults(draft.evaluation_results);
              if (draft.compliance_summary) {
                setComplianceSummary(draft.compliance_summary);
              }
              setCurrentStep(4);
            } else if (draft.extraction_result) {
              setCurrentStep(3);
            } else {
              setCurrentStep(2);
            }
          }
        } else {
          if (prodList.length > 0) {
            setSelectedProduct(prodList[0]);
          }
          const generatedId = await dataService.generateInspectionId();
          setInspectionId(generatedId);
        }
      } catch (err) {
        console.error('Failed to initialize new inspection:', err);
      } finally {
        setIsLoading(false);
      }
    }
    init();
  }, [existingDraftId]);

  // Filter products by search query
  const filteredProducts = products.filter(p => {
    const q = searchQuery.toLowerCase();
    return (
      p.product_name.toLowerCase().includes(q) ||
      p.brand.toLowerCase().includes(q) ||
      p.barcode.includes(q) ||
      p.category.toLowerCase().includes(q)
    );
  });

  const steps = [
    { num: 1, name: '1 Product', active: currentStep === 1, completed: currentStep > 1, enabled: true },
    { num: 2, name: '2 Capture Label', active: currentStep === 2, completed: currentStep > 2, enabled: true },
    { num: 3, name: '3 AI Analysis', active: currentStep === 3, completed: Boolean(extractionResult) || currentStep > 3, enabled: true },
    { num: 4, name: '4 Compliance', active: currentStep === 4, completed: currentStep > 4 || evaluationResults.length > 0, enabled: true },
    { num: 5, name: '5 Report', active: currentStep === 5, completed: false, enabled: currentStep === 5 },
  ];

  const officerId = user?.id || 'unknown';
  const audit = (type: string, payload: Record<string, unknown>, id = inspectionId) =>
    dataService.recordAudit(id, type, officerId, payload);

  /** Stores one photo: hash, place and time are fixed first, then the untouched original is saved and logged. */
  const storePhoto = async (blob: Blob, type: ImageType, source: 'camera' | 'file', fileName?: string, burst?: BurstInfo) => {
    const [quality, capture] = await Promise.all([checkImageQuality(blob), describeCapture(blob, { source, ...burst })]);
    const uploaded = await dataService.uploadInspectionImage(inspectionId, type, blob, {
      file_name: fileName,
      mime_type: blob.type || 'image/jpeg',
      file_size: blob.size,
      width: quality.width,
      height: quality.height,
      quality_warning: quality.warning,
      capture,
    });
    await audit('IMAGE_CAPTURED', {
      image_id: uploaded.id,
      image_type: type,
      original_sha256: capture.original_sha256,
      captured_at_utc: capture.captured_at_utc,
      captured_at_ist: capture.captured_at_ist,
      gps: capture.gps,
      gps_error: capture.gps_error ?? null,
      source,
      quality_tier: capture.quality_tier ?? null,
    });
    if (type === 'barcode') void prefillFromBarcode(blob);
    return uploaded;
  };

  /** Optional: a readable EAN-13 selects the matching master record for a universal scan. */
  const prefillFromBarcode = async (blob: Blob) => {
    const Detector = (window as any).BarcodeDetector;
    if (!Detector || !isGenericMode) return;
    try {
      const codes = await new Detector({ formats: ['ean_13'] }).detect(await createImageBitmap(blob));
      const code: string | undefined = codes[0]?.rawValue;
      if (!code || !selectedProduct) return;
      const next = products.find((p) => p.barcode === code || p.gtin === code) ?? { ...selectedProduct, barcode: code, gtin: code };
      setSelectedProduct(next);
      if (currentInspection) await dataService.updateInspection(currentInspection.id, { product: next, product_id: next.id });
    } catch {
      // no barcode support or none readable: the officer carries on without it
    }
  };

  const handleMarkIllegible = async (img: InspectionImage) => {
    const updated = await dataService.markPhysicallyIllegible(img);
    setCapturedImages((prev) => prev.map((i) => (i.id === img.id ? updated : i)));
    setExtractionResult(null);
    setTamper((t) => ({ ...t, answers: { ...t.answers, illegible_declaration: 'found' }, image_id: t.image_id ?? img.id }));
    await audit('SUBMITTED_AS_PHYSICALLY_ILLEGIBLE', {
      image_id: img.id,
      original_sha256: img.capture?.original_sha256 ?? null,
      reasons: img.capture?.quality_reasons ?? [],
    });
  };

  const needsRetake = (img: InspectionImage) =>
    img.capture?.quality_tier === 'HARD_REJECT' && !img.capture.physically_illegible;

  const saveTamper = async (next: TamperChecklist) => {
    setTamper(next);
    if (currentInspection) await dataService.updateInspection(currentInspection.id, { tamper_checklist: next });
  };

  // Advance from Step 1 (Product) to Step 2 (Capture Label)
  const handleProceedToCapture = async () => {
    setIsLoading(true);
    try {
      let currentId = inspectionId;
      if (!currentId) {
        currentId = await dataService.generateInspectionId();
        setInspectionId(currentId);
      }

      let prodToUse = selectedProduct;
      if (isGenericMode || !prodToUse) {
        prodToUse = {
          id: `custom-${Date.now()}`,
          barcode: 'GENERIC-SCAN',
          gtin: 'GENERIC-GTIN',
          brand: 'Packaged Commodity',
          product_name: customCommodityName || 'Universal Packaged Commodity',
          category: customCategory,
          subcategory: 'General',
          description: 'Universal packaged commodity inspection record',
          country_of_origin: 'India',
          net_quantity: '1',
          unit: 'units',
          mrp: 0,
          manufacturer: 'Declared on Package',
          manufacturer_address: 'Observed via label OCR',
          packer: 'Declared on Package',
          consumer_care: 'Declared on Package',
          label_version: '1.0',
          verification_status: 'unverified',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        setSelectedProduct(prodToUse);
      }

      // Create or update draft inspection in database
      const draft = await dataService.createInspection({
        inspection_id: currentId,
        inspector_id: user?.id || 'prof-001',
        inspector_name: user?.full_name || 'Inspector Officer',
        product_id: prodToUse.id,
        product: prodToUse,
        premise,
        status: 'draft',
        compliance_score: 0,
        notes: `Inspection draft initiated for ${prodToUse.product_name}. Awaiting label capture.`,
        images: capturedImages,
      });

      setCurrentInspection(draft);
      setCurrentStep(2);
      await audit('INSPECTION_STARTED', { premise }, currentId);
    } catch (e) {
      console.error('Failed to create inspection draft:', e);
    } finally {
      setIsLoading(false);
    }
  };

  // Proceed from Step 2 (Capture) to Step 3 (AI Analysis)
  const handleProceedToAiAnalysis = async () => {
    if (!selectedProduct) return;
    try {
      if (currentInspection) {
        await dataService.updateInspection(currentInspection.id, {
          images: capturedImages,
          status: 'analyzing',
        });
      }
    } catch (e) {
      console.warn('Failed to update inspection status before analysis:', e);
    }
    setCurrentStep(3);
  };

  // Trigger Rules Engine Evaluation & Proceed to Step 4
  const handleRunComplianceEvaluation = async () => {
    setIsLoading(true);
    try {
      // 1. Fetch active legal rules, exemptions, and applicability rules
      const [rules, exemptions, applicability] = await Promise.all([
        dataService.getLegalRules(),
        dataService.getRuleExemptions(),
        dataService.getRuleApplicabilities(),
      ]);

      // 2. Derive commodity info
      const commodityInfo: CommodityIdentification = extractionResult?.commodity_identification || commodityIdentification || {
        product_name: selectedProduct?.product_name || 'Packaged Commodity',
        category: (selectedProduct?.category || 'GENERAL').toUpperCase(),
        subcategory: selectedProduct?.subcategory,
        package_type: 'bottle',
        confidence: 0.9,
        category_status: 'identified',
      };

      setCommodityIdentification(commodityInfo);

      // 3. Execute deterministic rules engine
      const evalOutcome = LegalMetrologyRulesEngine.evaluateInspection(
        currentInspection?.id || inspectionId,
        extractionResult?.fields || [],
        commodityInfo,
        rules,
        exemptions,
        applicability,
        currentInspection?.inspection_date || new Date().toISOString(),
        tamper
      );

      setEvaluationResults(evalOutcome.results);
      setComplianceSummary(evalOutcome.summary);

      // 4. Save evaluation to storage
      if (currentInspection) {
        await dataService.saveInspectionEvaluation(
          currentInspection.id,
          evalOutcome.results,
          evalOutcome.summary,
          commodityInfo
        );
        await audit('TAMPER_CHECK', { answers: tamper.answers, notes: tamper.notes ?? null, image_id: tamper.image_id ?? null });
        await audit('RULES_EVALUATED', {
          results: evalOutcome.results.map((r) => ({
            rule_id: r.rule_id,
            rule_version: r.rule_version,
            rulepack_id: r.rulepack_id ?? null,
            status: r.status,
          })),
        });
      }

      setCurrentStep(4);
    } catch (err) {
      console.error('Failed to evaluate legal metrology compliance:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const unsettled = extractionResult
    ? fieldsNeedingReview(extractionResult.fields, extractionResult.commodity_identification?.category).length
    : 0;
  const finalizeBlockers = [
    !extractionResult && 'The label has not been read yet (Step 3).',
    unsettled > 0 && `${unsettled} declaration(s) still need your check in Step 3.`,
    TAMPER_CHECKS.some((c) => !tamper.answers[c.key]) && 'The tamper checklist in Step 3 is not complete.',
  ].filter((b): b is string => Boolean(b));

  /** Seals the inspection. After this the record and its photos can no longer be changed. */
  const handleFinalize = async () => {
    if (!currentInspection || finalizeBlockers.length > 0) return;
    const record = {
      inspection_id: inspectionId,
      premise,
      tamper_checklist: tamper,
      fields: extractionResult!.fields,
      evaluation_results: evaluationResults,
      images: capturedImages.map((i) => ({ id: i.id, original_sha256: i.capture?.original_sha256 ?? null })),
    };
    const bytes = new Blob([canonicalJson(record)]);
    await audit('FINALIZED', {
      record_sha256: await sha256Hex(bytes),
      overall_status: complianceSummary.overall_status,
      rule_versions: Object.fromEntries(evaluationResults.map((r) => [r.rule_id, `${r.rulepack_id ?? ''}@${r.rule_version}`])),
    });
    await dataService.updateInspection(currentInspection.id, {
      status: complianceSummary.overall_status,
      premise,
      tamper_checklist: tamper,
      finalized_at: new Date().toISOString(),
      finalized_by: officerId,
    });
    onInspectionCreated();
  };

  // Trigger File Input Picker
  const handleTriggerUpload = (type?: ImageType, replaceId?: string) => {
    if (type) setSelectedImageType(type);
    if (replaceId) setReplacingImageId(replaceId);
    else setReplacingImageId(null);

    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  // Open Camera Viewfinder
  const handleOpenCamera = (type?: ImageType, replaceId?: string) => {
    if (type) setSelectedImageType(type);
    if (replaceId) setReplacingImageId(replaceId);
    else setReplacingImageId(null);
    setIsCameraOpen(true);
  };

  // Handle Photo Captured from Camera Viewfinder — unlimited multi-photo session:
  // save each snapshot immediately and KEEP the camera open for as many shots as needed.
  const handlePhotoCaptured = async (blob: Blob, fileName: string, capturedType: ImageType, burst: BurstInfo) => {
    try {
      const faceType = capturedType || selectedImageType;
      if (replacingImageId) {
        await dataService.deleteInspectionImage(replacingImageId, inspectionId);
        setReplacingImageId(null);
      }
      const uploaded = await storePhoto(blob, faceType, 'camera', fileName, burst);
      setExtractionResult(null);
      setCapturedImages((prev) => [uploaded, ...prev.filter((img) => img.id !== uploaded.id)]);
    } catch (e) {
      console.error('Failed to save captured image:', e);
    }
  };

  // Infer packaging face from filename hint or next uncovered face in sequence
  const inferFaceForBatch = (fileName: string, usedTypes: Set<ImageType>, index: number): ImageType => {
    const lower = fileName.toLowerCase();
    if (/mrp|batch|expiry|stamp|seam/.test(lower)) return 'mrp_seam';
    if (/tamper|sticker/.test(lower)) return 'tamper';
    if (/front|pdp|main/.test(lower)) return 'front';
    if (/back|rear|ingredient|nutrition|decl/.test(lower)) return 'back';
    if (/barcode|ean|upc|gtin/.test(lower)) return 'barcode';
    if (/qr/.test(lower)) return 'qr';
    if (/top|cap|lid|neck/.test(lower)) return 'top';
    if (/bottom|base/.test(lower)) return 'bottom';
    if (/side|left|right/.test(lower)) return 'side';

    const order: ImageType[] = ['front', 'back', 'mrp_seam', 'side', 'top', 'bottom', 'barcode', 'qr', 'other'];
    for (const candidate of order) {
      if (!usedTypes.has(candidate)) return candidate;
    }
    return index % 2 === 0 ? 'side' : 'other';
  };

  // Handle 1 or N Files Selected from Local File Picker (or Drag & Drop)
  const processSelectedFiles = async (fileList: File[]) => {
    if (!fileList || fileList.length === 0 || !inspectionId) return;

    // Single file when replacing a specific image -> show single preview modal
    if (replacingImageId && fileList.length === 1) {
      const file = fileList[0];
      const quality = await checkImageQuality(file);
      const previewUrl = URL.createObjectURL(file);
      setPendingFileOrBlob(file);
      setPendingPreviewUrl(previewUrl);
      setPendingQuality(quality);
      return;
    }

    // Batch upload N images (1, 2, 5, 10+ photos at once) directly with smart face tagging!
    setIsSavingImage(true);
    try {
      const usedTypes = new Set<ImageType>(capturedImages.map((i) => i.image_type));
      const newlyUploaded: InspectionImage[] = [];

      for (let idx = 0; idx < fileList.length; idx++) {
        const file = fileList[idx];
        if (!file.type.startsWith('image/') && !/\.(jpe?g|png|webp|gif|bmp|avif|heic)$/i.test(file.name)) {
          continue;
        }
        const assignedType =
          fileList.length === 1 && !usedTypes.has(selectedImageType)
            ? selectedImageType
            : inferFaceForBatch(file.name, usedTypes, idx);
        usedTypes.add(assignedType);

        const uploaded = await storePhoto(file, assignedType, 'file', file.name);
        newlyUploaded.push(uploaded);
      }

      if (newlyUploaded.length > 0) {
        setExtractionResult(null);
        setCapturedImages((prev) => {
          const next = [...prev, ...newlyUploaded];
          suggestNextImageType(next);
          return next;
        });
      }
    } catch (e) {
      console.error('Failed to upload selected images:', e);
    } finally {
      setIsSavingImage(false);
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files: File[] = e.target.files ? Array.from<File>(e.target.files) : [];
    if (files.length === 0) return;
    await processSelectedFiles(files);
  };

  // Confirm and Save the Pending Image (used when replacing a single image)
  const handleConfirmPendingImage = async () => {
    if (!pendingFileOrBlob || !inspectionId) return;
    setIsSavingImage(true);

    try {
      if (replacingImageId) {
        await dataService.deleteInspectionImage(replacingImageId, inspectionId);
      }

      const uploaded = await storePhoto(
        pendingFileOrBlob,
        selectedImageType,
        'file',
        pendingFileOrBlob instanceof File ? pendingFileOrBlob.name : undefined
      );

      setExtractionResult(null);
      const nextImages = [uploaded, ...capturedImages.filter((img) => img.id !== uploaded.id)];
      setCapturedImages(nextImages);

      if (pendingPreviewUrl) URL.revokeObjectURL(pendingPreviewUrl);
      setPendingFileOrBlob(null);
      setPendingPreviewUrl(null);
      setPendingQuality(null);
      setReplacingImageId(null);

      suggestNextImageType(nextImages);
    } catch (e) {
      console.error('Failed to save image:', e);
    } finally {
      setIsSavingImage(false);
    }
  };

  const suggestNextImageType = (images: InspectionImage[]) => {
    const order: ImageType[] = ['front', 'back', 'mrp_seam', 'tamper', 'barcode', 'side', 'top', 'qr'];
    const capturedTypes = new Set(images.map(i => i.image_type));
    for (const t of order) {
      if (!capturedTypes.has(t)) {
        setSelectedImageType(t);
        break;
      }
    }
  };

  // Retake / Discard Pending Image
  const handleRetakePendingImage = () => {
    if (pendingPreviewUrl) URL.revokeObjectURL(pendingPreviewUrl);
    setPendingFileOrBlob(null);
    setPendingPreviewUrl(null);
    setPendingQuality(null);
    setReplacingImageId(null);
  };

  // Delete an Existing Image
  const handleDeleteImage = async (imageId: string) => {
    try {
      await dataService.deleteInspectionImage(imageId, inspectionId);
      await audit('IMAGE_REMOVED', { image_id: imageId });
      setExtractionResult(null);
      setCapturedImages((prev) => prev.filter((img) => img.id !== imageId));
    } catch (e) {
      console.error('Failed to delete image:', e);
    }
  };

  const handleChangeImageType = async (imageId: string, nextType: ImageType) => {
    setCapturedImages((prev) =>
      prev.map((img) => (img.id === imageId ? { ...img, image_type: nextType } : img))
    );
    setExtractionResult(null);
    await dataService.updateInspectionImageType(imageId, inspectionId, nextType);
  };

  // Save Draft and Return
  const handleSaveDraftAndExit = async () => {
    try {
      if (currentInspection) {
        await dataService.updateInspection(currentInspection.id, {
          status: 'draft',
          notes: `Draft updated with ${capturedImages.length} label image(s).`,
        });
      }
      setDraftSavedToast(true);
      setTimeout(() => {
        onInspectionCreated();
      }, 1000);
    } catch (e) {
      console.error('Failed to save draft:', e);
    }
  };

  const imageTypeLabels: Record<ImageType, string> = {
    front: 'Front (Principal Display Panel)',
    back: 'Back (Mandatory Declarations)',
    side: 'Side Panel',
    top: 'Top Face (Cap / Batch / Date)',
    bottom: 'Bottom Face',
    mrp_seam: 'MRP / Batch / Date Seam',
    tamper: 'Tamper / Over-Sticker Close-Up',
    barcode: 'Barcode / GTIN',
    qr: 'QR Code / Consumer Care',
    other: 'Other Label Feature',
  };

  return (
    <div id="new-inspection-workflow" className="space-y-6 pb-12">
      {/* Hidden File Input for Native Multi-File Upload (supports selecting N images at once) */}
      <input
        ref={fileInputRef}
        type="file"
        multiple={!replacingImageId}
        accept="image/*"
        onChange={handleFileSelected}
        className="hidden"
      />

      {/* Top Header & Cancel Button */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={currentStep > 1 ? () => setCurrentStep(currentStep - 1) : onCancel}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#004a99] hover:underline"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{currentStep > 1 ? `Back to Step ${currentStep - 1}` : 'Return to Register'}</span>
            </button>
            <span className="text-slate-300">•</span>
            <span className="text-xs font-mono font-bold text-slate-700">
              Inspection ID: {inspectionId || 'Generating...'}
            </span>
          </div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight mt-1">
            Universal Commodity Inspection
          </h1>
          <p className="text-xs text-slate-500">
            Automated statutory compliance audit engine under The Legal Metrology Act, 2009 & Packaged Commodities Rules, 2011
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          {currentStep >= 2 && (
            <button
              type="button"
              onClick={handleSaveDraftAndExit}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded shadow-2xs"
            >
              <Save className="w-3.5 h-3.5 text-slate-500" />
              <span>Save Draft</span>
            </button>
          )}
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded"
          >
            Cancel
          </button>
        </div>
      </div>

      {/* Workflow Stepper */}
      <div className="bg-white border border-slate-200 rounded-lg p-3 shadow-2xs">
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {steps.map((step) => (
            <div
              key={step.num}
              className={`p-2.5 rounded-md border text-xs flex items-center justify-between transition-all ${
                step.active
                  ? 'bg-[#004a99] text-white font-bold ring-1 ring-[#004a99]'
                  : step.completed
                  ? 'bg-slate-100 text-slate-800 border-slate-300 font-semibold cursor-pointer hover:bg-slate-200'
                  : 'bg-slate-50 text-slate-400 border-slate-200 opacity-80'
              }`}
              onClick={() => {
                if (step.completed) setCurrentStep(step.num);
              }}
            >
              <div className="flex items-center gap-1.5 truncate">
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] flex-shrink-0 ${
                    step.active
                      ? 'bg-white text-[#004a99] font-bold'
                      : step.completed
                      ? 'bg-slate-700 text-white'
                      : 'bg-slate-200 text-slate-500'
                  }`}
                >
                  {step.num}
                </span>
                <span className="truncate">{step.name.replace(/^\d+\s*/, '')}</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Toast Confirmation for Draft Save */}
      {draftSavedToast && (
        <div className="p-3 bg-emerald-50 border border-emerald-300 text-emerald-900 rounded text-xs flex items-center gap-2 animate-in fade-in">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
          <span className="font-semibold">Inspection record successfully saved as Draft! Returning to register...</span>
        </div>
      )}

      {/* ========================================================================= */}
      {/* STEP 1: PRODUCT / COMMODITY SELECTION */}
      {/* ========================================================================= */}
      {currentStep === 1 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Product Search & Roster or Generic Mode */}
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider mb-1">
                  Select Commodity to Inspect
                </h2>
                <p className="text-xs text-slate-500">
                  Select from registered commodities or initiate a universal packaging scan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsGenericMode(!isGenericMode)}
                className={`px-3 py-1.5 rounded text-xs font-bold border transition-colors ${
                  isGenericMode
                    ? 'bg-[#004a99] text-white border-[#004a99]'
                    : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                }`}
              >
                {isGenericMode ? 'Switch to Catalog' : '+ Universal Commodity Scan'}
              </button>
            </div>

            {isGenericMode ? (
              <div className="p-4 bg-blue-50/50 border border-blue-200 rounded-lg space-y-3 text-xs">
                <div className="flex items-center gap-2 text-blue-900 font-bold">
                  <Package className="w-4 h-4 text-[#004a99]" />
                  Universal / Unlisted Commodity Mode
                </div>
                <p className="text-slate-600 text-[11px]">
                  You can inspect any packaged commodity. Vision AI will automatically extract all visible declarations and classify the category, or you may specify it below.
                </p>

                <div>
                  <label className="block text-slate-700 font-semibold mb-1">Commodity Name / Identifier:</label>
                  <input
                    type="text"
                    value={customCommodityName}
                    onChange={(e) => setCustomCommodityName(e.target.value)}
                    placeholder="e.g., Premium Basmati Rice / Cold Pressed Oil..."
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded text-slate-900 text-xs focus:ring-2 focus:ring-[#004a99]"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-semibold mb-1">Commodity Category:</label>
                  <select
                    value={customCategory}
                    onChange={(e) => setCustomCategory(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded text-slate-900 text-xs focus:ring-2 focus:ring-[#004a99]"
                  >
                    <option value="GENERAL">General Packaged Commodity</option>
                    <option value="FOOD">Food & Provisions (FSSAI / Rules 2011)</option>
                    <option value="BEVERAGES">Beverage & Liquids</option>
                    <option value="COSMETICS">Cosmetics & Toiletries</option>
                    <option value="PERSONAL_CARE">Personal Care</option>
                    <option value="HOUSEHOLD">Household Goods</option>
                    <option value="ELECTRICAL_CONSUMER_GOODS">Electronics & Electrical Appliances</option>
                    <option value="STATIONERY">Stationery</option>
                  </select>
                </div>
              </div>
            ) : (
              <>
                {/* Search Input */}
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search product name, brand, or barcode..."
                    className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#004a99] focus:border-[#004a99]"
                  />
                </div>

                {/* Product Items List */}
                {isLoading ? (
                  <LoadingSpinner message="Loading registered commodities..." size="sm" />
                ) : filteredProducts.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-500">
                    No matching packaged commodities found for "{searchQuery}".
                  </div>
                ) : (
                  <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                    {filteredProducts.map((prod) => {
                      const isSelected = selectedProduct?.id === prod.id && !isGenericMode;
                      return (
                        <div
                          key={prod.id}
                          onClick={() => {
                            setSelectedProduct(prod);
                            setIsGenericMode(false);
                          }}
                          className={`p-3 rounded border text-xs cursor-pointer transition-all ${
                            isSelected
                              ? 'bg-blue-50 border-[#004a99] text-slate-900 ring-1 ring-[#004a99]'
                              : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-800'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="font-bold text-sm tracking-tight leading-snug text-slate-900">
                                {prod.product_name}
                              </div>
                              <div className="text-[11px] mt-0.5 text-slate-500">
                                Brand: <span className="font-semibold text-slate-800">{prod.brand}</span> • Category: {prod.category}
                              </div>
                            </div>
                            <div className="flex-shrink-0">
                              <StatusBadge status={prod.verification_status} size="sm" />
                            </div>
                          </div>

                          <div className="mt-2.5 pt-2 border-t border-slate-200/60 flex items-center justify-between text-[11px]">
                            <span className="font-mono text-slate-500">
                              Barcode: {prod.barcode}
                            </span>
                            <span className="font-semibold text-slate-900">
                              {prod.net_quantity} {prod.unit} • MRP ₹{prod.mrp.toFixed(2)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Right Column: Selected Commodity Details & Proceed */}
          <div className="lg:col-span-6 space-y-4">
            <PremiseForm value={premise} onChange={setPremise} />
            {(selectedProduct || isGenericMode) ? (
              <div className="bg-white border border-slate-200 rounded p-5 shadow-xs space-y-5">
                <div className="flex items-start justify-between pb-3 border-b border-slate-200">
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#004a99] font-mono">
                        Target Packaged Commodity
                      </span>
                      <StatusBadge status={selectedProduct?.verification_status || 'unverified'} size="sm" />
                    </div>
                    <h2 className="text-base font-bold text-slate-900">
                      {isGenericMode ? customCommodityName : selectedProduct?.product_name}
                    </h2>
                  </div>
                </div>

                {/* Specification Grid */}
                <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 p-4 rounded border border-slate-200">
                  <div>
                    <span className="text-slate-500 block text-[11px]">Commodity Category:</span>
                    <span className="font-semibold text-slate-900">{isGenericMode ? customCategory : selectedProduct?.category}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Country of Origin:</span>
                    <span className="font-semibold text-slate-900">{selectedProduct?.country_of_origin || 'Determined by label OCR'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Declared Net Quantity:</span>
                    <span className="font-semibold text-slate-900">
                      {isGenericMode ? 'To be verified on package' : `${selectedProduct?.net_quantity} ${selectedProduct?.unit}`}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Maximum Retail Price (MRP):</span>
                    <span className="font-semibold text-slate-900">
                      {isGenericMode ? 'To be verified on package' : `₹${selectedProduct?.mrp.toFixed(2)} (incl. of all taxes)`}
                    </span>
                  </div>
                </div>

                {/* Step Action Button: Proceed to Label Capture */}
                <div className="pt-2">
                  <button
                    id="btn-proceed-capture"
                    type="button"
                    onClick={handleProceedToCapture}
                    className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 bg-[#004a99] hover:bg-[#003d80] active:bg-[#002b5c] text-white font-bold text-sm rounded shadow-xs transition-colors"
                  >
                    <span>Proceed to Step 2 — Capture Label Images</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* STEP 2: CAPTURE & UPLOAD IMAGES (UNLIMITED N-PICTURE MULTI-SELECT) */}
      {/* ========================================================================= */}
      {currentStep === 2 && (
        <div className="space-y-6">
          <div
            className="bg-white border border-slate-200 rounded p-5 shadow-xs space-y-4"
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              const dropped: File[] = e.dataTransfer?.files ? Array.from<File>(e.dataTransfer.files) : [];
              if (dropped.length > 0) {
                processSelectedFiles(dropped);
              }
            }}
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200">
              <div>
                <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider mb-1">
                  Step 2: Capture or Select Any Number of Label Photos ({capturedImages.length} Saved)
                </h2>
                <p className="text-xs text-slate-500">
                  Select multiple photos at once (Front, Back, Nutrition, Ingredients, MRP/Date stamp, Sides, Barcode) or drag &amp; drop as many images as needed.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleOpenCamera()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#004a99] hover:bg-[#003d80] text-white text-xs font-bold rounded shadow-xs"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>Open Multi-Shot Camera</span>
                </button>
                <button
                  type="button"
                  disabled={isSavingImage}
                  onClick={() => handleTriggerUpload()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#FFE14D] hover:bg-[#ffd426] text-slate-900 text-xs font-bold rounded border-2 border-slate-900 shadow-[2px_2px_0_#111111]"
                >
                  <Upload className="w-3.5 h-3.5 text-slate-900" />
                  <span>{isSavingImage ? 'Adding Photos...' : '+ Select Multiple Photos'}</span>
                </button>
              </div>
            </div>

            {/* Dropzone / Gallery of Captured Images */}
            {capturedImages.length === 0 ? (
              <div
                onClick={() => handleTriggerUpload()}
                className="py-12 text-center border-2 border-dashed border-slate-400 hover:border-slate-900 bg-[#FFFDF5] rounded-lg p-6 space-y-3 cursor-pointer transition-colors"
              >
                <Upload className="w-10 h-10 text-slate-700 mx-auto" />
                <p className="font-bold text-slate-900 text-sm">
                  Click to select 1 or N label photos at once, or drag &amp; drop them here
                </p>
                <p className="text-slate-600 text-xs max-w-md mx-auto">
                  No photo limit — add Front Panel, Back Declarations, Close-up of MRP / Batch / Expiry Date, Ingredients, Nutrition Table, and Barcode for 100% OCR coverage.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                  {capturedImages.map((img, idx) => (
                    <div key={img.id} className="bg-white border-2 border-slate-900 rounded overflow-hidden shadow-[3px_3px_0_#111111] group relative">
                      <div className="h-36 bg-slate-900 relative">
                        <img src={img.image_url} alt={img.image_type} className="w-full h-full object-cover" />
                        <span className="absolute top-1.5 left-1.5 bg-[#FFE14D] text-[#111111] border border-[#111111] px-1.5 py-0.5 rounded text-[10px] font-mono font-bold">
                          #{idx + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() => setViewingImage(img)}
                          className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-xs font-bold"
                        >
                          <Eye className="w-4 h-4 mr-1" /> Inspect Full Size
                        </button>
                      </div>

                      <div className="p-2.5 bg-white space-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-1.5">
                          <select
                            aria-label={`Classification for photo ${idx + 1}`}
                            value={img.image_type}
                            onChange={(e) => handleChangeImageType(img.id, e.target.value as ImageType)}
                            className="flex-1 min-w-0 px-1.5 py-1 text-[11px] font-bold uppercase bg-slate-50 border border-slate-300 rounded text-slate-900"
                          >
                            <option value="front">Front Panel</option>
                            <option value="back">Back Declarations</option>
                            <option value="mrp_seam">MRP / Batch / Date</option>
                            <option value="tamper">Tamper / Sticker</option>
                            <option value="side">Side / Nutrition</option>
                            <option value="top">Top / Cap / Date</option>
                            <option value="bottom">Bottom Face</option>
                            <option value="barcode">Barcode / GTIN</option>
                            <option value="qr">QR / Consumer Care</option>
                            <option value="other">Other Close-Up</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => handleDeleteImage(img.id)}
                            className="p-1.5 text-rose-600 hover:bg-rose-50 rounded shrink-0"
                            title="Delete image"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="flex items-center justify-between text-[10px] text-slate-500 font-mono">
                          <span className="truncate">{img.file_name || img.image_type}</span>
                          <span className="shrink-0 font-bold text-slate-800">
                            {img.capture?.physically_illegible
                              ? 'Illegible pack'
                              : { PASS: 'Clear', ENHANCE: 'Will be restored', HARD_REJECT: 'Retake' }[img.capture?.quality_tier ?? 'PASS']}
                          </span>
                        </div>
                        {needsRetake(img) && (
                          <div className="space-y-1.5 pt-1 border-t border-slate-200">
                            <p className="text-[11px] text-rose-800 font-semibold">
                              {img.capture?.quality_reasons?.join('. ')}. This photo will not be read.
                            </p>
                            <button
                              type="button"
                              onClick={() => handleOpenCamera(img.image_type, img.id)}
                              className="w-full px-2 py-1 text-[11px] font-bold bg-[#B8F22D] text-[#111111] border-2 border-[#111111] rounded"
                            >
                              Retake photo
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMarkIllegible(img)}
                              className="w-full px-2 py-1 text-[11px] font-bold bg-white text-[#111111] border-2 border-[#111111] rounded"
                            >
                              Submit as physically illegible pack
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}

                  {/* Quick "+ Add More Photos" Tile */}
                  <button
                    type="button"
                    onClick={() => handleTriggerUpload()}
                    className="min-h-[196px] border-2 border-dashed border-slate-400 hover:border-slate-900 bg-[#FFFDF5] rounded flex flex-col items-center justify-center gap-2 p-4 text-xs font-bold text-slate-700 hover:text-slate-900 transition-colors"
                  >
                    <Upload className="w-6 h-6" />
                    <span>+ Add More Photos</span>
                    <span className="text-[10px] font-mono font-normal text-slate-500">Select 1 or N files</span>
                  </button>
                </div>
              </div>
            )}

            {/* Action Bar */}
            <div className="flex items-center justify-between pt-4 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setCurrentStep(1)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded shadow-2xs"
              >
                ← Back to Commodity Selection
              </button>

              <button
                type="button"
                disabled={capturedImages.every(needsRetake)}
                onClick={handleProceedToAiAnalysis}
                className="inline-flex items-center gap-1.5 px-6 py-2.5 text-xs font-bold text-white bg-[#004a99] hover:bg-[#003d80] disabled:bg-slate-300 rounded shadow-xs"
              >
                <span>Continue to Step 3: Read the Label</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* STEP 3: AI LABEL ANALYSIS (MULTI-PROVIDER VISION OCR PIPELINE) */}
      {/* ========================================================================= */}
      {currentStep === 3 && selectedProduct && (
        <AiAnalysisView
          officer={{ id: officerId, name: user?.full_name || 'Officer' }}
          inspectionId={inspectionId}
          images={capturedImages}
          product={selectedProduct}
          existingResult={extractionResult}
          onAnalysisComplete={(res) => {
            setExtractionResult(res);
            if (res.commodity_identification) {
              setCommodityIdentification(res.commodity_identification);
            }
            if (currentInspection) {
              setCurrentInspection({
                ...currentInspection,
                extraction_result: res,
                commodity_identification: res.commodity_identification,
                status: 'needs_review',
              });
            }
          }}
          onBackToCapture={() => setCurrentStep(2)}
          onProceedToCompliance={handleRunComplianceEvaluation}
          onSaveDraftAndExit={handleSaveDraftAndExit}
        />
      )}

      {currentStep === 3 && extractionResult && (
        <TamperChecklistForm value={tamper} images={capturedImages} onChange={saveTamper} />
      )}

      {/* ========================================================================= */}
      {/* STEP 4: STATUTORY COMPLIANCE RULES ENGINE */}
      {/* ========================================================================= */}
      {currentStep === 4 && (
        <ComplianceEvaluationView
          inspectionId={inspectionId}
          evaluationResults={evaluationResults}
          summary={complianceSummary}
          commodity={commodityIdentification}
          images={capturedImages}
          extraction={extractionResult}
          onUpdateResults={(newResults, newSummary, override) => {
            void audit('RULE_OVERRIDDEN', { ...override });
            setEvaluationResults(newResults);
            setComplianceSummary(newSummary);
            if (currentInspection) {
              dataService.saveInspectionEvaluation(
                currentInspection.id,
                newResults,
                newSummary,
                commodityIdentification
              );
            }
          }}
          onBackToAnalysis={() => setCurrentStep(3)}
          onProceedToReport={() => setCurrentStep(5)}
          onSaveDraft={handleSaveDraftAndExit}
        />
      )}

      {/* ========================================================================= */}
      {/* STEP 5: OFFICIAL AUDIT REPORT & CERTIFICATE */}
      {/* ========================================================================= */}
      {currentStep === 5 && currentInspection && (
        <InspectionReportView
          inspection={{
            ...currentInspection!,
            commodity_identification: commodityIdentification,
            product: selectedProduct || undefined,
            evaluation_results: evaluationResults,
            compliance_summary: complianceSummary,
            extraction_result: extractionResult ?? undefined,
            images: capturedImages,
            premise,
            tamper_checklist: tamper,
          }}
          blockers={finalizeBlockers}
          onPremiseChange={async (next) => {
            setPremise(next);
            await dataService.updateInspection(currentInspection!.id, { premise: next });
          }}
          onBackToCompliance={() => setCurrentStep(4)}
          onSaveAndExit={onInspectionCreated}
          onFinalize={handleFinalize}
        />
      )}

      {/* ========================================================================= */}
      {/* CAMERA VIEWFINDER MODAL */}
      {/* ========================================================================= */}
      {isCameraOpen && (
        <CameraCaptureView
          imageType={selectedImageType}
          onPhotoCaptured={handlePhotoCaptured}
          onCancel={() => setIsCameraOpen(false)}
          onFallbackUpload={() => {
            setIsCameraOpen(false);
            handleTriggerUpload(selectedImageType, replacingImageId || undefined);
          }}
        />
      )}

      {/* ========================================================================= */}
      {/* IMAGE PREVIEW & QUALITY VERIFICATION MODAL */}
      {/* ========================================================================= */}
      {pendingPreviewUrl && (
        <ImagePreviewModal
          imagePreviewUrl={pendingPreviewUrl}
          imageType={selectedImageType}
          quality={pendingQuality}
          isSaving={isSavingImage}
          onConfirm={handleConfirmPendingImage}
          onRetake={handleRetakePendingImage}
        />
      )}

      {/* ========================================================================= */}
      {/* FULL SCREEN IMAGE VIEWER MODAL */}
      {/* ========================================================================= */}
      {viewingImage && (
        <div className="fixed inset-0 z-50 bg-black/90 flex flex-col items-center justify-center p-4">
          <div className="w-full max-w-3xl flex items-center justify-between text-white pb-3">
            <div>
              <span className="text-xs font-mono uppercase text-slate-400">
                Inspection Asset • {viewingImage.image_type}
              </span>
              <h3 className="font-bold text-sm">{imageTypeLabels[viewingImage.image_type]}</h3>
            </div>
            <button
              type="button"
              onClick={() => setViewingImage(null)}
              className="p-2 text-slate-300 hover:text-white rounded"
            >
              ✕ Close
            </button>
          </div>
          <div className="max-w-3xl max-h-[80vh] overflow-auto">
            <img
              src={viewingImage.image_url}
              alt="Label view"
              className="max-w-full max-h-[75vh] object-contain rounded"
            />
          </div>
        </div>
      )}
    </div>
  );
};
