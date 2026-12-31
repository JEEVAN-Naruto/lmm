-- =========================================================================
-- LEGAL METROLOGY PACKAGED COMMODITY COMPLIANCE INSPECTION SYSTEM
-- DATABASE SCHEMA DEFINITION & SUPABASE MIGRATION
-- =========================================================================

-- Enable necessary extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. ENUM TYPES
CREATE TYPE user_role AS ENUM ('inspector', 'admin');
CREATE TYPE inspection_status AS ENUM ('draft', 'analyzing', 'needs_review', 'compliant', 'potential_non_compliant');
CREATE TYPE image_type AS ENUM ('front', 'back', 'side', 'top', 'bottom', 'barcode', 'qr', 'other');
CREATE TYPE verification_status AS ENUM ('verified', 'unverified', 'demo_data', 'under_review');
CREATE TYPE validation_type AS ENUM ('presence', 'regex', 'format', 'numeric_range', 'date_validity');

-- 2. PROFILES TABLE (Linked to auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    auth_user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL,
    employee_id TEXT UNIQUE NOT NULL,
    role user_role NOT NULL DEFAULT 'inspector',
    department TEXT NOT NULL DEFAULT 'Legal Metrology Department',
    designation TEXT NOT NULL DEFAULT 'Inspector (Legal Metrology)',
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 3. PRODUCTS TABLE
CREATE TABLE IF NOT EXISTS public.products (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    product_name TEXT NOT NULL,
    brand TEXT NOT NULL,
    category TEXT NOT NULL,
    subcategory TEXT NOT NULL,
    description TEXT,
    barcode TEXT UNIQUE NOT NULL,
    gtin TEXT,
    country_of_origin TEXT NOT NULL,
    manufacturer TEXT NOT NULL,
    manufacturer_address TEXT NOT NULL,
    packer TEXT NOT NULL,
    importer TEXT,
    net_quantity TEXT NOT NULL,
    unit TEXT NOT NULL,
    mrp NUMERIC(10, 2) NOT NULL,
    consumer_care TEXT NOT NULL,
    label_version TEXT NOT NULL DEFAULT '1.0',
    verification_status verification_status NOT NULL DEFAULT 'demo_data',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 4. PRODUCT IMAGES TABLE
CREATE TABLE IF NOT EXISTS public.product_images (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    product_id UUID REFERENCES public.products(id) ON DELETE CASCADE,
    image_url TEXT NOT NULL,
    image_type image_type NOT NULL DEFAULT 'front',
    uploaded_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 5. INSPECTIONS TABLE
CREATE TABLE IF NOT EXISTS public.inspections (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    inspection_id TEXT UNIQUE NOT NULL,
    inspector_id UUID REFERENCES public.profiles(id) ON DELETE RESTRICT,
    product_id UUID REFERENCES public.products(id) ON DELETE RESTRICT,
    inspection_date TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    status inspection_status NOT NULL DEFAULT 'needs_review',
    compliance_score NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 6. INSPECTION IMAGES TABLE
CREATE TABLE IF NOT EXISTS public.inspection_images (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    inspection_id UUID REFERENCES public.inspections(id) ON DELETE CASCADE,
    image_url TEXT NOT NULL,
    storage_path TEXT,
    image_type image_type NOT NULL DEFAULT 'front',
    file_name TEXT,
    mime_type TEXT,
    file_size BIGINT,
    width INTEGER,
    height INTEGER,
    uploaded_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 7. OCR RESULTS TABLE
CREATE TABLE IF NOT EXISTS public.ocr_results (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    inspection_image_id UUID REFERENCES public.inspection_images(id) ON DELETE CASCADE,
    raw_text TEXT NOT NULL,
    confidence NUMERIC(5, 2),
    bounding_boxes JSONB,
    processed_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 8. EXTRACTED DECLARATIONS TABLE
CREATE TABLE IF NOT EXISTS public.extracted_declarations (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    inspection_id UUID REFERENCES public.inspections(id) ON DELETE CASCADE,
    declaration_type TEXT NOT NULL,
    extracted_value TEXT NOT NULL,
    normalized_value TEXT,
    confidence NUMERIC(5, 2),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 9. LEGAL RULES TABLE
CREATE TABLE IF NOT EXISTS public.legal_rules (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    rule_id TEXT UNIQUE NOT NULL,
    rule_name TEXT NOT NULL,
    category TEXT NOT NULL,
    requirement TEXT NOT NULL,
    applicability_condition TEXT NOT NULL,
    validation_type validation_type NOT NULL DEFAULT 'presence',
    validation_expression TEXT,
    source_document TEXT NOT NULL,
    source_url TEXT,
    source_section TEXT NOT NULL DEFAULT '',
    effective_from DATE NOT NULL,
    effective_to DATE,
    version TEXT NOT NULL DEFAULT '1.0',
    amendment_reference TEXT,
    active BOOLEAN NOT NULL DEFAULT true,
    priority INTEGER NOT NULL DEFAULT 50,
    verification_status TEXT NOT NULL DEFAULT 'verified',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 9B. RULE EXEMPTIONS & RULE APPLICABILITY TABLES
CREATE TABLE IF NOT EXISTS public.rule_exemptions (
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

CREATE TABLE IF NOT EXISTS public.rule_applicability (
    id TEXT PRIMARY KEY,
    rule_id TEXT NOT NULL,
    category_code TEXT,
    condition_type TEXT NOT NULL,
    condition_value TEXT NOT NULL,
    priority INTEGER NOT NULL DEFAULT 0
);

-- 10. COMPLIANCE RESULTS TABLE
CREATE TABLE IF NOT EXISTS public.compliance_results (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    inspection_id UUID REFERENCES public.inspections(id) ON DELETE CASCADE,
    rule_id UUID REFERENCES public.legal_rules(id) ON DELETE RESTRICT,
    status TEXT NOT NULL, -- 'compliant', 'non_compliant', 'warning'
    detected_value TEXT,
    expected_value TEXT,
    findings_detail TEXT,
    checked_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 11. REPORTS TABLE
CREATE TABLE IF NOT EXISTS public.reports (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    inspection_id UUID UNIQUE REFERENCES public.inspections(id) ON DELETE CASCADE,
    report_number TEXT UNIQUE NOT NULL,
    report_data JSONB NOT NULL,
    pdf_storage_path TEXT,
    generated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- =========================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- =========================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inspections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inspection_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.legal_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.compliance_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;

-- Helper function to check admin role
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM public.profiles
    WHERE auth_user_id = auth.uid() AND role = 'admin' AND is_active = true
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Profiles Policies
CREATE POLICY "Users can view active profiles" ON public.profiles
    FOR SELECT USING (auth.role() = 'authenticated');

CREATE POLICY "Admins can manage all profiles" ON public.profiles
    FOR ALL USING (public.is_admin());

-- Products Policies
CREATE POLICY "Authenticated users can view products" ON public.products
    FOR SELECT USING (auth.role() = 'authenticated');

CREATE POLICY "Admins can manage products" ON public.products
    FOR ALL USING (public.is_admin());

-- Inspections Policies
CREATE POLICY "Inspectors can view their own inspections" ON public.inspections
    FOR SELECT USING (
        auth.role() = 'authenticated' AND (
            inspector_id IN (SELECT id FROM public.profiles WHERE auth_user_id = auth.uid())
            OR public.is_admin()
        )
    );

CREATE POLICY "Inspectors can create inspections" ON public.inspections
    FOR INSERT WITH CHECK (
        auth.role() = 'authenticated' AND
        inspector_id IN (SELECT id FROM public.profiles WHERE auth_user_id = auth.uid())
    );

CREATE POLICY "Inspectors can update their own draft inspections" ON public.inspections
    FOR UPDATE USING (
        auth.role() = 'authenticated' AND (
            inspector_id IN (SELECT id FROM public.profiles WHERE auth_user_id = auth.uid())
            OR public.is_admin()
        )
    );

CREATE POLICY "Admins can manage all inspections" ON public.inspections
    FOR ALL USING (public.is_admin());

-- Inspection Images Policies
CREATE POLICY "Inspectors can view images of their inspections" ON public.inspection_images
    FOR SELECT USING (
        auth.role() = 'authenticated' AND (
            inspection_id IN (
                SELECT id FROM public.inspections
                WHERE inspector_id IN (SELECT id FROM public.profiles WHERE auth_user_id = auth.uid())
            )
            OR public.is_admin()
        )
    );

CREATE POLICY "Inspectors can upload images to their inspections" ON public.inspection_images
    FOR INSERT WITH CHECK (
        auth.role() = 'authenticated' AND (
            inspection_id IN (
                SELECT id FROM public.inspections
                WHERE inspector_id IN (SELECT id FROM public.profiles WHERE auth_user_id = auth.uid())
            )
            OR public.is_admin()
        )
    );

CREATE POLICY "Inspectors can delete images of their draft inspections" ON public.inspection_images
    FOR DELETE USING (
        auth.role() = 'authenticated' AND (
            inspection_id IN (
                SELECT id FROM public.inspections
                WHERE inspector_id IN (SELECT id FROM public.profiles WHERE auth_user_id = auth.uid())
            )
            OR public.is_admin()
        )
    );

CREATE POLICY "Admins can manage all inspection images" ON public.inspection_images
    FOR ALL USING (public.is_admin());

-- Legal Rules Policies
CREATE POLICY "Inspectors can read active legal rules" ON public.legal_rules
    FOR SELECT USING (auth.role() = 'authenticated' AND active = true);

CREATE POLICY "Admins can manage legal rules" ON public.legal_rules
    FOR ALL USING (public.is_admin());

-- =========================================================================
-- INITIAL DEMO SEED DATA (COCA-COLA DEMO PRODUCT & LEGAL RULES)
-- =========================================================================

-- Demo Product: Coca-Cola Packaged Beverage (Clearly Marked DEMO DATA)
INSERT INTO public.products (
    id, product_name, brand, category, subcategory, description,
    barcode, gtin, country_of_origin, manufacturer, manufacturer_address,
    packer, net_quantity, unit, mrp, consumer_care, label_version, verification_status
) VALUES (
    'c0c4c01a-0000-0000-0000-000000000001',
    'Coca-Cola Original Taste Carbonated Soft Drink (750 ml)',
    'Coca-Cola',
    'Packaged Beverage',
    'Carbonated Soft Drinks',
    'DEMO DATA: Carbonated water beverage in PET bottle packaging.',
    '8901764012297',
    '08901764012297',
    'India',
    'Hindustan Coca-Cola Beverages Pvt. Ltd. (DEMO DATA)',
    'Plot No. 12, Industrial Area, Sector 5, Greater Noida, UP - 201306 (DEMO DATA)',
    'Hindustan Coca-Cola Beverages Pvt. Ltd. (DEMO DATA)',
    '750',
    'mL',
    40.00,
    'Toll Free: 1800-208-2653 / Email: indiahelpline@coca-cola.com (DEMO DATA)',
    '2026-v1.2',
    'demo_data'
) ON CONFLICT (barcode) DO NOTHING;

-- Demo Legal Rules: Legal Metrology (Packaged Commodities) Rules
INSERT INTO public.legal_rules (
    rule_id, rule_name, category, requirement,
    applicability_condition, validation_type, source_document, effective_from, version, active
) VALUES
(
    'LMR-PC-01',
    'Name and Address of Manufacturer/Packer',
    'Identification',
    'Name and complete postal address of the manufacturer, packer, or importer must be clearly declared on the principal display panel.',
    'all_packaged_commodities',
    'presence',
    'Legal Metrology (Packaged Commodities) Rules, Rule 6(1)(a)',
    '2011-04-01',
    '2024.1',
    true
),
(
    'LMR-PC-02',
    'Country of Origin Declaration',
    'Origin',
    'Country of origin or manufacturer must be explicitly declared on imported and domestic pre-packaged commodities.',
    'all_packaged_commodities',
    'presence',
    'Legal Metrology (Packaged Commodities) Amendment Rules, Rule 6(1)(aa)',
    '2018-01-01',
    '2024.1',
    true
),
(
    'LMR-PC-03',
    'Net Quantity Declaration with Standard Metric Units',
    'Quantity',
    'Net quantity must be declared in terms of the standard unit of weight or measure (g, kg, mL, L) with minimum specified font height.',
    'liquid_and_solid_packages',
    'format',
    'Legal Metrology (Packaged Commodities) Rules, Rule 6(1)(b) & Rule 7',
    '2011-04-01',
    '2024.1',
    true
),
(
    'LMR-PC-04',
    'Maximum Retail Price (MRP) Declaration (Inclusive of all taxes)',
    'Pricing',
    'Retail sale price of the package in standard format: "MRP Rs. / INR xx.xx (incl. of all taxes)".',
    'all_retail_commodities',
    'format',
    'Legal Metrology (Packaged Commodities) Rules, Rule 6(1)(e)',
    '2011-04-01',
    '2024.1',
    true
),
(
    'LMR-PC-05',
    'Date of Manufacture / Packaging / Import',
    'Date Marking',
    'The month and year in which the commodity is manufactured or pre-packed or imported must be stated.',
    'all_packaged_commodities',
    'date_validity',
    'Legal Metrology (Packaged Commodities) Rules, Rule 6(1)(d)',
    '2011-04-01',
    '2024.1',
    true
),
(
    'LMR-PC-06',
    'Consumer Care Contact Details',
    'Consumer Protection',
    'Name, address, telephone number, and email address of the person or office who can be contacted in case of consumer complaints.',
    'all_packaged_commodities',
    'presence',
    'Legal Metrology (Packaged Commodities) Rules, Rule 6(2)',
    '2011-04-01',
    '2024.1',
    true
) ON CONFLICT (rule_id) DO NOTHING;

-- =========================================================================
-- FSSAI FOOD LABELLING RULES, EXEMPTIONS & APPLICABILITY SEED
-- Food Safety and Standards (Labelling and Display) Regulations, 2020
-- =========================================================================
ALTER TABLE public.legal_rules ADD COLUMN IF NOT EXISTS source_url TEXT;
ALTER TABLE public.legal_rules ADD COLUMN IF NOT EXISTS source_section TEXT NOT NULL DEFAULT '';
ALTER TABLE public.legal_rules ADD COLUMN IF NOT EXISTS amendment_reference TEXT;
ALTER TABLE public.legal_rules ADD COLUMN IF NOT EXISTS priority INTEGER NOT NULL DEFAULT 50;
ALTER TABLE public.legal_rules ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'verified';

INSERT INTO public.legal_rules (
    rule_id, rule_name, category, requirement, applicability_condition,
    validation_type, validation_expression, source_document, source_url, source_section,
    effective_from, version, amendment_reference, active, priority, verification_status
) VALUES
(
    'FSSAI-LICENSE',
    'FSSAI Logo & 14-digit Licence / Registration Number',
    'FSSAI Food Safety Labelling',
    'The FSSAI logo and the 14-digit FSSAI licence or registration number of the manufacturer / brand owner must be displayed on the label.',
    'food_and_beverages_only',
    'regex',
    '(\d[\s-]?){13}\d',
    'Food Safety and Standards (Labelling and Display) Regulations, 2020',
    'https://www.fssai.gov.in',
    'Regulation 5(7) – FSSAI Logo and License Number',
    '2022-07-01',
    '2026.1',
    'Read with FSS Act, 2006 and FSS (Packaging) Regulations, 2018',
    true,
    88,
    'active'
),
(
    'FSSAI-VEG-SYMBOL',
    'Vegetarian / Non-Vegetarian Symbol',
    'FSSAI Food Safety Labelling',
    'Vegetarian food must carry a green filled circle inside a green square; non-vegetarian food must carry a brown filled triangle inside a brown square, displayed prominently on the principal display panel.',
    'food_and_beverages_only',
    'presence',
    NULL,
    'Food Safety and Standards (Labelling and Display) Regulations, 2020',
    'https://www.fssai.gov.in',
    'Regulation 5(4) – Declaration Regarding Veg or Non-Veg',
    '2022-07-01',
    '2026.1',
    'Read with FSS Act, 2006 and FSS (Packaging) Regulations, 2018',
    true,
    84,
    'active'
),
(
    'FSSAI-INGREDIENTS',
    'List of Ingredients (Descending Order)',
    'FSSAI Food Safety Labelling',
    'A complete list of ingredients must be declared in descending order of their composition by weight or volume at the time of manufacture, including declared food additives.',
    'food_and_beverages_only',
    'presence',
    NULL,
    'Food Safety and Standards (Labelling and Display) Regulations, 2020',
    'https://www.fssai.gov.in',
    'Regulation 5(2) – List of Ingredients',
    '2022-07-01',
    '2026.1',
    'Read with FSS Act, 2006 and FSS (Packaging) Regulations, 2018',
    true,
    80,
    'active'
),
(
    'FSSAI-NUTRITION',
    'Nutritional Information Panel',
    'FSSAI Food Safety Labelling',
    'Nutritional information must declare Energy (kcal), Protein, Carbohydrate, Total Sugars & Added Sugars, Total Fat, Saturated Fat, Trans Fat and Sodium per 100 g / 100 ml and per serve.',
    'food_and_beverages_only',
    'presence',
    NULL,
    'Food Safety and Standards (Labelling and Display) Regulations, 2020',
    'https://www.fssai.gov.in',
    'Regulation 5(3) – Nutritional Information',
    '2022-07-01',
    '2026.1',
    'Read with FSS Act, 2006 and FSS (Packaging) Regulations, 2018',
    true,
    78,
    'active'
),
(
    'FSSAI-EXPIRY',
    'Use By / Expiry / Best Before Date',
    'FSSAI Food Safety Labelling',
    'The "Use By" / "Expiry" date (and "Best Before" where applicable) must be declared on the label in addition to the date of manufacture or packing.',
    'food_and_beverages_only',
    'date_validity',
    NULL,
    'Food Safety and Standards (Labelling and Display) Regulations, 2020',
    'https://www.fssai.gov.in',
    'Regulation 5(10) – Date Marking (Expiry / Use By)',
    '2022-07-01',
    '2026.1',
    'Read with FSS Act, 2006 and FSS (Packaging) Regulations, 2018',
    true,
    76,
    'active'
),
(
    'FSSAI-ALLERGEN',
    'Allergen Declaration',
    'FSSAI Food Safety Labelling',
    'Presence of allergens must be declared — cereals containing gluten, crustaceans, milk, eggs, fish, peanuts, tree nuts, soy and sulphites (≥10 mg/kg). Exempt where the observed ingredient list contains none of the statutory allergens.',
    'food_and_beverages_only',
    'presence',
    NULL,
    'Food Safety and Standards (Labelling and Display) Regulations, 2020',
    'https://www.fssai.gov.in',
    'Regulation 5(14) – Declaration Regarding Food Allergen',
    '2022-07-01',
    '2026.1',
    'Read with FSS Act, 2006 and FSS (Packaging) Regulations, 2018',
    true,
    72,
    'active'
),
(
    'FSSAI-BATCH',
    'Batch / Lot / Code Number',
    'FSSAI Food Safety Labelling',
    'A batch number, lot number or code number identifying the production batch must be declared on the package for traceability and recall.',
    'food_and_beverages_only',
    'presence',
    NULL,
    'Food Safety and Standards (Labelling and Display) Regulations, 2020',
    'https://www.fssai.gov.in',
    'Regulation 5(9) – Lot / Code / Batch Identification',
    '2022-07-01',
    '2026.1',
    'Read with FSS Act, 2006 and FSS (Packaging) Regulations, 2018',
    true,
    68,
    'active'
) ON CONFLICT (rule_id) DO UPDATE SET
    rule_name               = EXCLUDED.rule_name,
    category                = EXCLUDED.category,
    requirement             = EXCLUDED.requirement,
    applicability_condition = EXCLUDED.applicability_condition,
    validation_type         = EXCLUDED.validation_type,
    validation_expression   = EXCLUDED.validation_expression,
    source_document         = EXCLUDED.source_document,
    source_url              = EXCLUDED.source_url,
    source_section          = EXCLUDED.source_section,
    effective_from          = EXCLUDED.effective_from,
    version                 = EXCLUDED.version,
    amendment_reference     = EXCLUDED.amendment_reference,
    active                  = EXCLUDED.active,
    priority                = EXCLUDED.priority,
    verification_status     = EXCLUDED.verification_status,
    updated_at              = timezone('utc'::text, now());

INSERT INTO public.rule_exemptions (
    id, rule_id, condition, description, source_document, source_section, effective_from, active
) VALUES
('ex-fssai-01', 'FSSAI-NUTRITION', 'single_ingredient_unmodified_food_or_drinking_water',
 'Single-ingredient foods with no added nutrients or additives — such as plain packaged drinking water, natural mineral water, raw unblended tea/coffee, and whole single spices — are exempt from mandatory Nutritional Information declaration under Regulation 5(3).',
 'Food Safety and Standards (Labelling and Display) Regulations, 2020', 'Regulation 5(3) – Nutritional Information', '2022-07-01', true),
('ex-fssai-02', 'FSSAI-NUTRITION', 'small_surface_area_package_up_to_100_sq_cm',
 'Food packages with a total surface area of not more than 100 sq cm (not bearing nutrition or health claims) are exempt from mandatory Nutritional Information table declaration under Regulation 5(3) & Regulation 8(1).',
 'Food Safety and Standards (Labelling and Display) Regulations, 2020', 'Regulation 5(3) & Regulation 8(1)', '2022-07-01', true),
('ex-fssai-03', 'FSSAI-ALLERGEN', 'no_statutory_allergens_in_ingredients',
 'Food and beverage products whose observed ingredient list contains none of the statutory allergens (gluten cereals, crustaceans, milk, eggs, fish, peanuts, tree nuts, soy, or sulphites ≥10 mg/kg) are exempt from carrying a separate allergen warning declaration under Regulation 5(14).',
 'Food Safety and Standards (Labelling and Display) Regulations, 2020', 'Regulation 5(14) – Declaration Regarding Food Allergen', '2022-07-01', true)
ON CONFLICT (id) DO UPDATE SET
    rule_id         = EXCLUDED.rule_id,
    condition       = EXCLUDED.condition,
    description     = EXCLUDED.description,
    source_document = EXCLUDED.source_document,
    source_section  = EXCLUDED.source_section,
    effective_from  = EXCLUDED.effective_from,
    active          = EXCLUDED.active;

INSERT INTO public.rule_applicability (
    id, rule_id, category_code, condition_type, condition_value, priority
) VALUES
('app-fssai-01', 'FSSAI-LICENSE',     'FOOD',      'category', 'food_and_beverages_only', 88),
('app-fssai-02', 'FSSAI-LICENSE',     'BEVERAGES', 'category', 'food_and_beverages_only', 88),
('app-fssai-03', 'FSSAI-VEG-SYMBOL',  'FOOD',      'category', 'food_and_beverages_only', 84),
('app-fssai-04', 'FSSAI-VEG-SYMBOL',  'BEVERAGES', 'category', 'food_and_beverages_only', 84),
('app-fssai-05', 'FSSAI-INGREDIENTS', 'FOOD',      'category', 'food_and_beverages_only', 80),
('app-fssai-06', 'FSSAI-INGREDIENTS', 'BEVERAGES', 'category', 'food_and_beverages_only', 80),
('app-fssai-07', 'FSSAI-NUTRITION',   'FOOD',      'category', 'food_and_beverages_only', 78),
('app-fssai-08', 'FSSAI-NUTRITION',   'BEVERAGES', 'category', 'food_and_beverages_only', 78),
('app-fssai-09', 'FSSAI-EXPIRY',      'FOOD',      'category', 'food_and_beverages_only', 76),
('app-fssai-10', 'FSSAI-EXPIRY',      'BEVERAGES', 'category', 'food_and_beverages_only', 76),
('app-fssai-11', 'FSSAI-ALLERGEN',    'FOOD',      'category', 'food_and_beverages_only', 72),
('app-fssai-12', 'FSSAI-ALLERGEN',    'BEVERAGES', 'category', 'food_and_beverages_only', 72),
('app-fssai-13', 'FSSAI-BATCH',       'FOOD',      'category', 'food_and_beverages_only', 68),
('app-fssai-14', 'FSSAI-BATCH',       'BEVERAGES', 'category', 'food_and_beverages_only', 68)
ON CONFLICT (id) DO UPDATE SET
    rule_id         = EXCLUDED.rule_id,
    category_code   = EXCLUDED.category_code,
    condition_type  = EXCLUDED.condition_type,
    condition_value = EXCLUDED.condition_value,
    priority        = EXCLUDED.priority;

-- =========================================================================
-- FSSAI FOOD SAFETY LABELLING RULES, EXEMPTIONS & APPLICABILITY SEED
-- Food Safety and Standards (Labelling and Display) Regulations, 2020
-- =========================================================================

INSERT INTO public.legal_rules (
    rule_id, rule_name, category, requirement, applicability_condition,
    validation_type, validation_expression, source_document, source_url, source_section,
    effective_from, version, amendment_reference, active, priority, verification_status
) VALUES
(
    'FSSAI-LICENSE',
    'FSSAI Logo & 14-digit Licence / Registration Number',
    'FSSAI Food Safety Labelling',
    'The FSSAI logo and the 14-digit FSSAI licence or registration number of the manufacturer / brand owner must be displayed on the label.',
    'food_and_beverages_only',
    'regex',
    '(\d[\s-]?){13}\d',
    'Food Safety and Standards (Labelling and Display) Regulations, 2020',
    'https://www.fssai.gov.in',
    'Regulation 5(7) – FSSAI Logo and License Number',
    '2022-07-01',
    '2026.1',
    'Read with FSS Act, 2006 and FSS (Packaging) Regulations, 2018',
    true,
    88,
    'active'
),
(
    'FSSAI-VEG-SYMBOL',
    'Vegetarian / Non-Vegetarian Symbol',
    'FSSAI Food Safety Labelling',
    'Vegetarian food must carry a green filled circle inside a green square; non-vegetarian food must carry a brown filled triangle inside a brown square, displayed prominently on the principal display panel.',
    'food_and_beverages_only',
    'presence',
    NULL,
    'Food Safety and Standards (Labelling and Display) Regulations, 2020',
    'https://www.fssai.gov.in',
    'Regulation 5(4) – Declaration Regarding Veg or Non-Veg',
    '2022-07-01',
    '2026.1',
    'Read with FSS Act, 2006 and FSS (Packaging) Regulations, 2018',
    true,
    84,
    'active'
),
(
    'FSSAI-INGREDIENTS',
    'List of Ingredients (Descending Order)',
    'FSSAI Food Safety Labelling',
    'A complete list of ingredients must be declared in descending order of their composition by weight or volume at the time of manufacture, including declared food additives.',
    'food_and_beverages_only',
    'presence',
    NULL,
    'Food Safety and Standards (Labelling and Display) Regulations, 2020',
    'https://www.fssai.gov.in',
    'Regulation 5(2) – List of Ingredients',
    '2022-07-01',
    '2026.1',
    'Read with FSS Act, 2006 and FSS (Packaging) Regulations, 2018',
    true,
    80,
    'active'
),
(
    'FSSAI-NUTRITION',
    'Nutritional Information Panel',
    'FSSAI Food Safety Labelling',
    'Nutritional information must declare Energy (kcal), Protein, Carbohydrate, Total Sugars & Added Sugars, Total Fat, Saturated Fat, Trans Fat and Sodium per 100 g / 100 ml and per serve.',
    'food_and_beverages_only',
    'presence',
    NULL,
    'Food Safety and Standards (Labelling and Display) Regulations, 2020',
    'https://www.fssai.gov.in',
    'Regulation 5(3) – Nutritional Information',
    '2022-07-01',
    '2026.1',
    'Read with FSS Act, 2006 and FSS (Packaging) Regulations, 2018',
    true,
    78,
    'active'
),
(
    'FSSAI-EXPIRY',
    'Use By / Expiry / Best Before Date',
    'FSSAI Food Safety Labelling',
    'The "Use By" / "Expiry" date (and "Best Before" where applicable) must be declared on the label in addition to the date of manufacture or packing.',
    'food_and_beverages_only',
    'date_validity',
    NULL,
    'Food Safety and Standards (Labelling and Display) Regulations, 2020',
    'https://www.fssai.gov.in',
    'Regulation 5(10) – Date Marking (Expiry / Use By)',
    '2022-07-01',
    '2026.1',
    'Read with FSS Act, 2006 and FSS (Packaging) Regulations, 2018',
    true,
    76,
    'active'
),
(
    'FSSAI-ALLERGEN',
    'Allergen Declaration',
    'FSSAI Food Safety Labelling',
    'Presence of allergens must be declared — cereals containing gluten, crustaceans, milk, eggs, fish, peanuts, tree nuts, soy and sulphites (≥10 mg/kg). Exempt where the observed ingredient list contains none of the statutory allergens.',
    'food_and_beverages_only',
    'presence',
    NULL,
    'Food Safety and Standards (Labelling and Display) Regulations, 2020',
    'https://www.fssai.gov.in',
    'Regulation 5(14) – Declaration Regarding Food Allergen',
    '2022-07-01',
    '2026.1',
    'Read with FSS Act, 2006 and FSS (Packaging) Regulations, 2018',
    true,
    72,
    'active'
),
(
    'FSSAI-BATCH',
    'Batch / Lot / Code Number',
    'FSSAI Food Safety Labelling',
    'A batch number, lot number or code number identifying the production batch must be declared on the package for traceability and recall.',
    'food_and_beverages_only',
    'presence',
    NULL,
    'Food Safety and Standards (Labelling and Display) Regulations, 2020',
    'https://www.fssai.gov.in',
    'Regulation 5(9) – Lot / Code / Batch Identification',
    '2022-07-01',
    '2026.1',
    'Read with FSS Act, 2006 and FSS (Packaging) Regulations, 2018',
    true,
    68,
    'active'
) ON CONFLICT (rule_id) DO UPDATE SET
    rule_name               = EXCLUDED.rule_name,
    category                = EXCLUDED.category,
    requirement             = EXCLUDED.requirement,
    applicability_condition = EXCLUDED.applicability_condition,
    validation_type         = EXCLUDED.validation_type,
    validation_expression   = EXCLUDED.validation_expression,
    source_document         = EXCLUDED.source_document,
    source_url              = EXCLUDED.source_url,
    source_section          = EXCLUDED.source_section,
    effective_from          = EXCLUDED.effective_from,
    version                 = EXCLUDED.version,
    amendment_reference     = EXCLUDED.amendment_reference,
    active                  = EXCLUDED.active,
    priority                = EXCLUDED.priority,
    verification_status     = EXCLUDED.verification_status,
    updated_at              = timezone('utc'::text, now());

INSERT INTO public.rule_exemptions (
    id, rule_id, condition, description, source_document, source_section, effective_from, active
) VALUES
('ex-fssai-01', 'FSSAI-NUTRITION', 'single_ingredient_unmodified_food_or_drinking_water',
 'Single-ingredient foods with no added nutrients or additives — such as plain packaged drinking water, natural mineral water, raw unblended tea/coffee, and whole single spices — are exempt from mandatory Nutritional Information declaration under Regulation 5(3).',
 'Food Safety and Standards (Labelling and Display) Regulations, 2020', 'Regulation 5(3) – Nutritional Information', '2022-07-01', true),
('ex-fssai-02', 'FSSAI-NUTRITION', 'small_surface_area_package_up_to_100_sq_cm',
 'Food packages with a total surface area of not more than 100 sq cm (not bearing nutrition or health claims) are exempt from mandatory Nutritional Information table declaration under Regulation 5(3) & Regulation 8(1).',
 'Food Safety and Standards (Labelling and Display) Regulations, 2020', 'Regulation 5(3) & Regulation 8(1)', '2022-07-01', true),
('ex-fssai-03', 'FSSAI-ALLERGEN', 'no_statutory_allergens_in_ingredients',
 'Food and beverage products whose observed ingredient list contains none of the statutory allergens (gluten cereals, crustaceans, milk, eggs, fish, peanuts, tree nuts, soy, or sulphites ≥10 mg/kg) are exempt from carrying a separate allergen warning declaration under Regulation 5(14).',
 'Food Safety and Standards (Labelling and Display) Regulations, 2020', 'Regulation 5(14) – Declaration Regarding Food Allergen', '2022-07-01', true)
ON CONFLICT (id) DO UPDATE SET
    rule_id         = EXCLUDED.rule_id,
    condition       = EXCLUDED.condition,
    description     = EXCLUDED.description,
    source_document = EXCLUDED.source_document,
    source_section  = EXCLUDED.source_section,
    effective_from  = EXCLUDED.effective_from,
    active          = EXCLUDED.active;

INSERT INTO public.rule_applicability (
    id, rule_id, category_code, condition_type, condition_value, priority
) VALUES
('app-fssai-01', 'FSSAI-LICENSE',     'FOOD',      'category', 'food_and_beverages_only', 88),
('app-fssai-02', 'FSSAI-LICENSE',     'BEVERAGES', 'category', 'food_and_beverages_only', 88),
('app-fssai-03', 'FSSAI-VEG-SYMBOL',  'FOOD',      'category', 'food_and_beverages_only', 84),
('app-fssai-04', 'FSSAI-VEG-SYMBOL',  'BEVERAGES', 'category', 'food_and_beverages_only', 84),
('app-fssai-05', 'FSSAI-INGREDIENTS', 'FOOD',      'category', 'food_and_beverages_only', 80),
('app-fssai-06', 'FSSAI-INGREDIENTS', 'BEVERAGES', 'category', 'food_and_beverages_only', 80),
('app-fssai-07', 'FSSAI-NUTRITION',   'FOOD',      'category', 'food_and_beverages_only', 78),
('app-fssai-08', 'FSSAI-NUTRITION',   'BEVERAGES', 'category', 'food_and_beverages_only', 78),
('app-fssai-09', 'FSSAI-EXPIRY',      'FOOD',      'category', 'food_and_beverages_only', 76),
('app-fssai-10', 'FSSAI-EXPIRY',      'BEVERAGES', 'category', 'food_and_beverages_only', 76),
('app-fssai-11', 'FSSAI-ALLERGEN',    'FOOD',      'category', 'food_and_beverages_only', 72),
('app-fssai-12', 'FSSAI-ALLERGEN',    'BEVERAGES', 'category', 'food_and_beverages_only', 72),
('app-fssai-13', 'FSSAI-BATCH',       'FOOD',      'category', 'food_and_beverages_only', 68),
('app-fssai-14', 'FSSAI-BATCH',       'BEVERAGES', 'category', 'food_and_beverages_only', 68)
ON CONFLICT (id) DO UPDATE SET
    rule_id         = EXCLUDED.rule_id,
    category_code   = EXCLUDED.category_code,
    condition_type  = EXCLUDED.condition_type,
    condition_value = EXCLUDED.condition_value,
    priority        = EXCLUDED.priority;
