export type UserRole = 'inspector' | 'admin';

export type InspectionStatus = 'draft' | 'analyzing' | 'needs_review' | 'compliant' | 'potential_non_compliant';

export type ImageType = 'front' | 'back' | 'side' | 'top' | 'bottom' | 'barcode' | 'qr' | 'mrp_seam' | 'tamper' | 'other';

export type VerificationStatus = 'verified' | 'unverified' | 'demo_data' | 'under_review';

export type FieldObservationStatus = 'clearly_detected' | 'partially_detected' | 'unclear' | 'not_observed';

export type RuleVerificationStatus = 'draft' | 'pending_verification' | 'verified' | 'active' | 'superseded' | 'archived';

export type RuleEvaluationResultType =
  | 'PASS'
  | 'COMPLIANT'
  | 'FAIL'
  | 'NON_COMPLIANT'
  | 'NOT_OBSERVED'
  | 'UNCLEAR'
  | 'EXEMPT'
  | 'MANUAL_REVIEW';

/** Spec-level verdict: anything not proven either way is `unverified`, never `fail`. */
export type RuleStatus = 'pass' | 'fail' | 'unverified' | 'exempt';

export type QualityTier = 'PASS' | 'ENHANCE' | 'HARD_REJECT';

/** Rectangle in fractions (0..1) of the image it refers to. */
export interface NormalizedBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface QualityMetrics {
  sharpness: number;
  glare_ratio: number;
  brightness: number;
  contrast: number;
}

export interface GpsFix {
  latitude: number;
  longitude: number;
  accuracy_m: number;
}

/** Evidence facts fixed on the device at the moment of capture. */
export interface CaptureMetadata {
  original_sha256: string | null;
  captured_at_utc: string;
  captured_at_ist: string;
  source?: 'camera' | 'file';
  file_modified_at?: string;
  gps: GpsFix | null;
  gps_error?: string;
  burst_id?: string;
  burst_frames?: number;
  quality_tier?: QualityTier;
  quality_metrics?: QualityMetrics;
  quality_reasons?: string[];
  physically_illegible?: boolean;
}

export type WorkflowState = 'captured_offline' | 'queued' | 'extracted' | 'needs_review' | 'finalized';

export type OverrideReasonCode =
  | 'ocr_misread'
  | 'smudged_inkjet'
  | 'curved_surface'
  | 'over_stickered'
  | 'not_present_on_pack';

export interface FieldReview {
  action: 'confirmed' | 'corrected' | 'unreadable' | 'not_present';
  reason_code?: OverrideReasonCode;
  previous_value: string | null;
  previous_raw_text: string | null;
  reviewer_id: string;
  reviewer_name: string;
  reviewed_at: string;
}

export type TamperCheckKey =
  | 'mrp_scratched_or_altered'
  | 'dual_mrp_sticker'
  | 'sticker_over_declaration'
  | 'torn_declaration'
  | 'illegible_declaration';

export interface TamperChecklist {
  answers: Partial<Record<TamperCheckKey, 'found' | 'not_found'>>;
  notes?: string;
  image_id?: string;
}

export interface PremiseDetails {
  shop_name?: string;
  proprietor?: string;
  address?: string;
  gstin?: string;
  fssai_license?: string;
  batch_lot?: string;
}

export interface ImageProcessingRecord {
  image_id?: string;
  quality_tier: QualityTier;
  metrics: QualityMetrics;
  reasons: string[];
  input_sha256: string;
  enhanced_sha256?: string;
  enhanced_url?: string;
  enhancement_version?: string;
  transforms_applied: string[];
}

export interface AuditEvent {
  event_id: string;
  inspection_id: string;
  event_type: string;
  inspector_id: string;
  payload: Record<string, unknown>;
  client_time_utc: string;
}

export interface AuditEntry extends AuditEvent {
  seq: number;
  recorded_at_utc: string;
  recorded_at_ist: string;
  payload_sha256: string;
  prev_hash: string;
  entry_hash: string;
}

export type RuleApplicabilityStatus = 'applicable' | 'exempt' | 'not_applicable';

export type RuleValidationType =
  | 'PRESENCE'
  | 'TEXT_MATCH'
  | 'NUMERIC'
  | 'UNIT'
  | 'DATE'
  | 'MRP'
  | 'CONDITIONAL'
  | 'CATEGORY_SPECIFIC'
  | 'MANUAL_REVIEW';

export type TopLevelCommodityCategory =
  | 'BEVERAGES'
  | 'FOOD'
  | 'PERSONAL_CARE'
  | 'HOUSEHOLD'
  | 'COSMETICS'
  | 'ELECTRICAL_CONSUMER_GOODS'
  | 'STATIONERY'
  | 'TEXTILES'
  | 'PHARMACEUTICAL_RELATED'
  | 'OTHER';

export interface CommodityCategory {
  id: string;
  name: string;
  code: TopLevelCommodityCategory | string;
  parent_id?: string;
  description: string;
  active: boolean;
  created_at: string;
}

export interface CommodityIdentification {
  category: TopLevelCommodityCategory | string;
  subcategory?: string;
  product_name?: string;
  brand?: string;
  generic_name?: string;
  product_variant?: string;
  package_type?: 'bottle' | 'can' | 'pouch' | 'box' | 'carton' | 'tetra_pak' | 'wrapper' | 'jar' | 'tin' | 'other';
  confidence: number; // 0.0 to 1.0
  category_status: 'identified' | 'needs_review';
  notes?: string;
}

export type DeclarationCategory =
  | 'Product Identity'
  | 'Quantity'
  | 'Pricing'
  | 'Manufacturer'
  | 'Packer'
  | 'Importer'
  | 'Country of Origin'
  | 'Consumer Care'
  | 'Dates & Batch'
  | 'Identification & Codes'
  | 'Other Declarations';

export interface MultiImageObservation {
  image_id?: string;
  image_type: ImageType;
  observed_value: string | null;
  status: FieldObservationStatus;
  evidence_text: string | null;
}

export interface ExtractedDeclarationField {
  field_key: string;
  field_name: string;
  category: DeclarationCategory;
  value: string | number | null;
  status: FieldObservationStatus;
  confidence: number; // 0.0 to 1.0
  evidence_text: string | null;
  source_image_id?: string;
  source_image_type?: ImageType;
  observations_by_image?: MultiImageObservation[];
  notes?: string;
  raw_text?: string | null;
  normalized_value?: string | null;
  bbox?: NormalizedBox | null; // in the enhanced working copy when one exists
  bbox_original?: NormalizedBox | null; // in the untouched original
  quality_tier?: QualityTier;
  alternate_readings?: string[];
  review?: FieldReview;
}

export interface RawImageOcrResult {
  image_id?: string;
  image_type: ImageType;
  image_url?: string;
  raw_text: string;
  detected_elements_count: number;
}

export interface LabelExtractionResult {
  id: string;
  inspection_id: string;
  analyzed_at: string;
  model_used: string;
  images_analyzed_count: number;
  overall_readability: 'high' | 'medium' | 'low' | 'unreadable';
  conflict_detected: boolean;
  conflicts_summary?: string[];
  commodity_identification?: CommodityIdentification;
  fields: ExtractedDeclarationField[];
  raw_ocr: RawImageOcrResult[];
  image_processing?: ImageProcessingRecord[];
  notes?: string;
  status: 'completed' | 'failed' | 'partial';
}

export interface Profile {
  id: string;
  auth_user_id: string;
  full_name: string;
  employee_id: string;
  role: UserRole;
  department: string;
  designation: string;
  is_active: boolean;
  email?: string;
  created_at: string;
  updated_at: string;
}

export interface Product {
  id: string;
  product_name: string;
  brand: string;
  category: string;
  subcategory: string;
  description: string;
  barcode: string;
  gtin: string;
  country_of_origin: string;
  manufacturer: string;
  manufacturer_address: string;
  packer: string;
  importer?: string;
  net_quantity: string;
  unit: string;
  mrp: number;
  consumer_care: string;
  label_version: string;
  verification_status: VerificationStatus;
  created_at: string;
  updated_at: string;
}

export interface InspectionImage {
  id: string;
  inspection_id: string;
  image_url: string;
  storage_path?: string;
  image_type: ImageType;
  uploaded_at: string;
  file_name?: string;
  mime_type?: string;
  file_size?: number;
  width?: number;
  height?: number;
  quality_warning?: string;
  capture?: CaptureMetadata;
}

export interface LegalRule {
  id: string;
  rule_id: string;
  rule_name: string;
  category: string;
  requirement: string;
  applicability_condition: string;
  validation_type: RuleValidationType;
  validation_expression?: string;
  source_document: string;
  source_url?: string;
  source_section: string;
  effective_from: string;
  effective_to?: string;
  version: string;
  amendment_reference?: string;
  active: boolean;
  priority: number;
  verification_status: RuleVerificationStatus;
  rulepack_id?: string;
  created_at: string;
  updated_at: string;
}

export interface RuleExemption {
  id: string;
  rule_id: string;
  condition: string;
  description: string;
  source_document: string;
  source_section?: string;
  effective_from: string;
  effective_to?: string;
  active: boolean;
}

export interface RuleApplicability {
  id: string;
  rule_id: string;
  category_code?: string;
  condition_type: 'category' | 'package_type' | 'net_quantity' | 'origin' | 'channel' | 'custom';
  condition_value: string;
  priority: number;
}

export interface ComplianceEvaluationResult {
  id: string;
  inspection_id: string;
  rule_id: string;
  rule_version: string;
  rule_name: string;
  requirement: string;
  category: string;
  source_document: string;
  source_section: string;
  applicability_status: RuleApplicabilityStatus;
  result: RuleEvaluationResultType;
  status?: RuleStatus;
  rulepack_id?: string;
  evidence_field_key?: string;
  evidence_bbox?: NormalizedBox | null;
  evidence_bbox_original?: NormalizedBox | null;
  evidence_quality_tier?: QualityTier;
  evidence_value?: string | number | null;
  evidence_text?: string | null;
  source_image_id?: string;
  source_image_type?: string;
  reason: string;
  inspector_override?: boolean;
  is_overridden?: boolean;
  inspector_override_result?: RuleEvaluationResultType;
  inspector_notes?: string;
  evaluated_at: string;
}

export interface ComplianceSummary {
  inspection_id: string;
  overall_status: 'compliant' | 'needs_review' | 'potential_non_compliant';
  total_rules: number;
  passed: number;
  failed: number;
  not_observed: number;
  unclear: number;
  exempt: number;
  manual_review: number;
  generated_at: string;
}

export interface ComplianceFinding {
  rule_id: string;
  rule_name: string;
  category: string;
  status: 'compliant' | 'non_compliant' | 'warning';
  detected_value?: string;
  required_value?: string;
  remarks: string;
}

export interface Inspection {
  id: string;
  inspection_id: string;
  inspector_id: string;
  inspector_name?: string;
  product_id?: string;
  product?: Product;
  commodity_identification?: CommodityIdentification;
  inspection_date: string;
  status: InspectionStatus;
  compliance_score: number; // 0 - 100
  notes: string;
  findings?: ComplianceFinding[];
  evaluation_results?: ComplianceEvaluationResult[];
  compliance_summary?: ComplianceSummary;
  images?: InspectionImage[];
  extraction_result?: LabelExtractionResult;
  workflow_state?: WorkflowState;
  premise?: PremiseDetails;
  tamper_checklist?: TamperChecklist;
  finalized_at?: string;
  finalized_by?: string;
  created_at: string;
  updated_at: string;
}

export interface GeneratedReport {
  id: string;
  report_id: string;
  inspection_id: string;
  version: number;
  generated_by: string;
  generated_by_name: string;
  generated_at: string;
  file_url_pdf?: string;
  file_url_editable?: string;
  pdf_storage_path?: string;
  editable_storage_path?: string;
  report_data: {
    inspection_id: string;
    inspection_date: string;
    inspector_name: string;
    inspector_id: string;
    department?: string;
    designation?: string;
    commodity?: CommodityIdentification;
    product?: Product;
    summary: ComplianceSummary;
    evaluation_results: ComplianceEvaluationResult[];
    images: {
      id: string;
      image_type: ImageType;
      image_url: string;
      file_name?: string;
      capture?: CaptureMetadata;
    }[];
    premise?: PremiseDetails;
    tamper_checklist?: TamperChecklist;
    image_processing?: ImageProcessingRecord[];
    audit_head_hash?: string;
    legal_disclaimer: string;
    version: number;
  };
}

export interface InspectionSearchFilters {
  query?: string;
  status?: string;
  category?: string;
  brand?: string;
  inspectorName?: string;
  startDate?: string;
  endDate?: string;
}

export interface InspectorDashboardMetrics {
  totalInspections: number;
  compliantCount: number;
  needsReviewCount: number;
  potentialNonCompliantCount: number;
  complianceRate: number;
  recentActivityTimeline: { date: string; count: number; compliant: number; nonCompliant: number }[];
  recentInspections: Inspection[];
}

export interface AdminDashboardMetrics {
  totalInspections: number;
  totalOfficers: number;
  totalViolations: number;
  overallComplianceRate: number;
  mostFlaggedCategories: { category: string; count: number; violationRate: number }[];
  mostCitedRules: { rule_id: string; rule_name: string; violationCount: number; category: string }[];
  violationTimeline: { period: string; inspections: number; violations: number; complianceRate: number }[];
  inspectorActivity: {
    inspector_id: string;
    inspector_name: string;
    totalInspections: number;
    compliant: number;
    violations: number;
    lastActive: string;
  }[];
}

