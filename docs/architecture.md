# Legal Metrology Compliance Inspection System — Architecture Documentation

## 1. System Overview

The **Legal Metrology Compliance Scanner** is an enterprise government-grade platform engineered to assist Legal Metrology Officers (LMOs) and enforcement directorates in conducting systematic, automated, and legally-defensible compliance inspections of pre-packaged commodities under the **Legal Metrology Act, 2009** and the **Legal Metrology (Packaged Commodities) Rules, 2011**.

```mermaid
graph TD
    A[Commodity Package Capture] --> B[Multi-Face Image Preprocessing]
    B --> C[Gemini Multimodal Vision OCR]
    C --> D[Universal Commodity Identification]
    D --> E[Deterministic Rules Engine]
    E --> F[Officer Inspection Ledger & Overrides]
    F --> G[Compliance Report Generation - PDF/DOCX]
    F --> H[Audited Database & Storage]
    H --> I[Admin Intelligence & Analytics]
```

---

## 2. Core Architectural Principles

1. **Deterministic Rule Evaluation**:
   AI models (Gemini Vision) are strictly restricted to empirical observation and visual text extraction. Rule compliance decisions are evaluated using deterministic TypeScript logic mapped directly to codified statutory rules.
2. **Statutory Legal Safety & Officer Authority**:
   All automated outputs are legally advisory. The designated inspecting officer retains exclusive statutory authority to review, override, and legally certify inspection findings.
3. **Immutable Report Versioning**:
   Every generated enforcement report is assigned a sequential version (`v1`, `v2`, ...) and archived immutably with full evidence snapshots to maintain legal chain-of-custody.
4. **Resilient Dual-Mode Operation**:
   The system functions seamlessly against Supabase PostgreSQL and Storage, with zero-setup automatic LocalStorage and Base64 fallback when cloud services are offline.

---

## 3. Technology Stack

| Layer | Technologies | Purpose |
|---|---|---|
| **Frontend UI** | React 18, TypeScript, Tailwind CSS, Lucide Icons | Responsive enterprise government console (`#004a99` design system) |
| **Vision AI** | Google Gemini Multimodal Flash (`google-genai` SDK) | Multi-image label OCR, bounding detection, commodity classification |
| **Data & Auth** | Supabase PostgreSQL, Supabase Auth, Row-Level Security (RLS) | Relational inspection storage, user profiles, image metadata |
| **Storage** | Supabase Storage Buckets (`inspection-images`, `reports`) | High-resolution image assets and generated document archives |
| **Document Engine** | Pure TypeScript HTML-to-Blob & WordprocessingML | Fixed submission-ready PDFs and editable DOCX certificates |
| **Build & Dev** | Vite, Bun / Node.js | Modern HMR bundling and deployment packaging |

---

## 4. Subsystem Breakdown

### 4.1. Universal Commodity Capture & Image Ingestion
- Supports multi-angle packaging captures: `front`, `back`, `side`, `top`, `bottom`, `barcode`, `qr`, and `other`.
- Real-time client-side image quality analysis (resolution checks, blur detection, aspect validation).
- Live camera stream capture with mobile camera switching (`environment` vs `user`).

### 4.2. Gemini Multimodal Extraction Engine
- Ingests multiple packaging image buffers simultaneously.
- Extracts structured declaration keys:
  - Manufacturer / Packer / Importer name & complete physical address
  - Common / generic commodity name
  - Net quantity declarations & standardized metric units
  - Maximum Retail Price (MRP) format (inclusive of all taxes)
  - Unit Sale Price (USP) calculations
  - Month & year of manufacture / packing / import
  - Consumer care contact details (telephone & email)
  - Country of origin (for imported goods)
  - Best before / expiry date markings

### 4.3. Codified Rules Engine
- Evaluates extracted label parameters against active statutory rules stored in the database.
- Implements category-specific validation expressions, conditional requirements, and statutory exemptions (e.g., packages under 10g/10ml, institutional sales, raw agricultural commodities).
- Computes granular rule findings: `PASS`, `FAIL`, `NOT_OBSERVED`, `UNCLEAR`, and `EXEMPT`.
- Applies FSSAI food labelling rules (FSS Act, 2006 / Labelling & Display Regulations, 2020) to `FOOD` and `BEVERAGES` commodities — see [fssai-compliance.md](fssai-compliance.md).

### 4.4. Compliance Reporting & Export Subsystem
- **PDF Generation**: Standardized government layout with Ministry emblems, reference grids, photographic evidence strips, and statutory legal safety disclaimers.
- **DOCX Generation**: Standard Microsoft Word document with editable XML/HTML structures for formal legal notice preparation.
- **Immutable Version History**: Ensures past filed reports are never overwritten when new inspections are conducted on the same batch.

---

## 5. Security & Row-Level Access (RLS)

- **Inspector Role**: Restricted to inspecting assigned commodities, creating inspection drafts, viewing personal inspection history, and generating signed reports.
- **Admin Role**: Full system access across all regional commands, macro enforcement analytics, statutory rule versioning and amendment configuration, and officer roster management.
