# Legal Metrology Compliance Inspection System — Database Schema & Data Model

## 1. Schema Overview

The database uses PostgreSQL (managed via Supabase). It enforces strong referential integrity, timestamp tracking (`created_at`, `updated_at`), status enums, and Row-Level Security (RLS) policies.

```mermaid
erDiagram
    PROFILES ||--o{ INSPECTIONS : "conducts"
    PRODUCTS ||--o{ INSPECTIONS : "references"
    COMMODITY_CATEGORIES ||--o{ RULE_APPLICABILITY : "scoped to"
    LEGAL_RULES ||--o{ RULE_APPLICABILITY : "defines"
    LEGAL_RULES ||--o{ RULE_EXEMPTIONS : "has"
    INSPECTIONS ||--o{ INSPECTION_IMAGES : "contains"
    INSPECTIONS ||--o{ REPORTS : "generates"
```

---

## 2. Table Specifications

### 2.1. `profiles`
User accounts and authorized officer identities.
```sql
CREATE TABLE profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    auth_user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL,
    employee_id TEXT UNIQUE NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('inspector', 'admin')),
    department TEXT NOT NULL DEFAULT 'Legal Metrology Department',
    designation TEXT NOT NULL DEFAULT 'Inspector',
    is_active BOOLEAN NOT NULL DEFAULT true,
    email TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### 2.2. `commodity_categories`
Classification taxonomy for pre-packaged commodities.
```sql
CREATE TABLE commodity_categories (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    code TEXT UNIQUE NOT NULL,
    parent_id TEXT REFERENCES commodity_categories(id),
    description TEXT,
    active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### 2.3. `products`
Master catalog of pre-packaged goods and reference label specifications.
```sql
CREATE TABLE products (
    id TEXT PRIMARY KEY,
    product_name TEXT NOT NULL,
    brand TEXT NOT NULL,
    category TEXT NOT NULL,
    subcategory TEXT,
    description TEXT,
    barcode TEXT UNIQUE,
    gtin TEXT,
    country_of_origin TEXT NOT NULL DEFAULT 'India',
    manufacturer TEXT NOT NULL,
    manufacturer_address TEXT NOT NULL,
    packer TEXT,
    importer TEXT,
    net_quantity TEXT NOT NULL,
    unit TEXT NOT NULL,
    mrp NUMERIC(10,2) NOT NULL,
    consumer_care TEXT NOT NULL,
    label_version TEXT NOT NULL DEFAULT '1.0',
    verification_status TEXT NOT NULL CHECK (verification_status IN ('verified', 'unverified', 'demo_data', 'under_review')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### 2.4. `legal_rules`
Statutory compliance rules codified from Legal Metrology Acts and Amendments.
```sql
CREATE TABLE legal_rules (
    id TEXT PRIMARY KEY,
    rule_id TEXT NOT NULL,
    rule_name TEXT NOT NULL,
    category TEXT NOT NULL,
    requirement TEXT NOT NULL,
    applicability_condition TEXT NOT NULL,
    validation_type TEXT NOT NULL CHECK (validation_type IN ('PRESENCE', 'TEXT_MATCH', 'NUMERIC', 'UNIT', 'DATE', 'MRP', 'CONDITIONAL', 'CATEGORY_SPECIFIC', 'MANUAL_REVIEW')),
    validation_expression TEXT,
    source_document TEXT NOT NULL,
    source_url TEXT,
    source_section TEXT NOT NULL,
    effective_from DATE NOT NULL,
    effective_to DATE,
    version TEXT NOT NULL DEFAULT '2024.1',
    amendment_reference TEXT,
    active BOOLEAN NOT NULL DEFAULT true,
    priority INTEGER NOT NULL DEFAULT 50,
    verification_status TEXT NOT NULL CHECK (verification_status IN ('draft', 'pending_verification', 'verified', 'active', 'superseded', 'archived')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### 2.5. `rule_exemptions`
Statutory exemptions permitted under specific rules (e.g., small packaging, institutional trade).
```sql
CREATE TABLE rule_exemptions (
    id TEXT PRIMARY KEY,
    rule_id TEXT NOT NULL,
    condition TEXT NOT NULL,
    description TEXT NOT NULL,
    source_document TEXT NOT NULL,
    source_section TEXT,
    effective_from DATE NOT NULL,
    effective_to DATE,
    active BOOLEAN NOT NULL DEFAULT true
);
```

### 2.6. `rule_applicability`
Mapping between commodity categories/packaging characteristics and rule mandates.
```sql
CREATE TABLE rule_applicability (
    id TEXT PRIMARY KEY,
    rule_id TEXT NOT NULL,
    category_code TEXT,
    condition_type TEXT NOT NULL CHECK (condition_type IN ('category', 'package_type', 'net_quantity', 'origin', 'channel', 'custom')),
    condition_value TEXT NOT NULL,
    priority INTEGER NOT NULL DEFAULT 50
);
```

### 2.7. `inspections`
Core audit records of field inspections conducted by officers.
```sql
CREATE TABLE inspections (
    id TEXT PRIMARY KEY,
    inspection_id TEXT UNIQUE NOT NULL,
    inspector_id UUID REFERENCES profiles(id),
    product_id TEXT REFERENCES products(id),
    inspection_date TIMESTAMPTZ NOT NULL DEFAULT now(),
    status TEXT NOT NULL CHECK (status IN ('draft', 'analyzing', 'needs_review', 'compliant', 'potential_non_compliant')),
    compliance_score NUMERIC(5,2) NOT NULL DEFAULT 0.00,
    notes TEXT,
    commodity_identification JSONB,
    extraction_result JSONB,
    evaluation_results JSONB,
    compliance_summary JSONB,
    findings JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### 2.8. `inspection_images`
Metadata and storage paths for captured packaging assets.
```sql
CREATE TABLE inspection_images (
    id TEXT PRIMARY KEY,
    inspection_id TEXT NOT NULL,
    image_url TEXT NOT NULL,
    storage_path TEXT,
    image_type TEXT NOT NULL CHECK (image_type IN ('front', 'back', 'side', 'top', 'bottom', 'barcode', 'qr', 'other')),
    file_name TEXT,
    mime_type TEXT DEFAULT 'image/jpeg',
    file_size INTEGER,
    width INTEGER,
    height INTEGER,
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### 2.9. `reports`
Immutably versioned compliance certificate records and download paths.
```sql
CREATE TABLE reports (
    id TEXT PRIMARY KEY,
    report_id TEXT UNIQUE NOT NULL,
    inspection_id TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    generated_by UUID REFERENCES profiles(id),
    generated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    file_url_pdf TEXT,
    file_url_editable TEXT,
    pdf_storage_path TEXT,
    editable_storage_path TEXT,
    report_data JSONB NOT NULL
);
```

---

## 3. Storage Buckets

1. **`inspection-images`**:
   - Stores raw and preprocessed commodity captures.
   - Hierarchy: `inspection-images/{inspection_id}/{image_type}/{timestamp}_{filename}`
2. **`reports`**:
   - Stores generated PDF and DOCX documents.
   - Hierarchy: `reports/{inspection_id}/v{version}/{timestamp}_report.{ext}`
