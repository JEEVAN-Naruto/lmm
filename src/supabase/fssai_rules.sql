-- FSSAI Food Labelling Rules, Statutory Exemptions & Category Applicability seed (Supabase / PostgreSQL)
-- Run in the Supabase SQL Editor after migration.sql (or schema.sql).
-- Idempotent: uses ON CONFLICT (id) DO UPDATE SET ... so re-running updates existing rows cleanly.
-- Mirrors FSSAI_LEGAL_RULES, INITIAL_RULE_EXEMPTIONS, and INITIAL_RULE_APPLICABILITY in src/supabase/seedData.ts.

CREATE TABLE IF NOT EXISTS public.rule_exemptions (
  id              text primary key,
  rule_id         text not null,
  condition       text not null,
  description     text not null,
  source_document text not null,
  source_section  text,
  effective_from  date not null,
  effective_to    date,
  active          boolean not null default true
);

CREATE TABLE IF NOT EXISTS public.rule_applicability (
  id              text primary key,
  rule_id         text not null,
  category_code   text,
  condition_type  text not null,
  condition_value text not null,
  priority        integer not null default 0
);

-- 1. FSSAI Legal Rules (Food Safety and Standards (Labelling and Display) Regulations, 2020)
INSERT INTO public.legal_rules (
  id, rule_id, rule_name, category, requirement, applicability_condition,
  validation_type, validation_expression, source_document, source_url, source_section,
  effective_from, version, amendment_reference, active, priority, verification_status
) VALUES
('rule-fssai-01', 'FSSAI-LICENSE', 'FSSAI Logo & 14-digit Licence / Registration Number', 'FSSAI Food Safety Labelling',
 'The FSSAI logo and the 14-digit FSSAI licence or registration number of the manufacturer / brand owner must be displayed on the label.',
 'food_and_beverages_only', 'TEXT_MATCH', '(\d[\s-]?){13}\d',
 'Food Safety and Standards (Labelling and Display) Regulations, 2020', 'https://www.fssai.gov.in', 'Regulation 5(7) – FSSAI Logo and License Number',
 '2022-07-01', '2026.1', 'Read with FSS Act, 2006 and FSS (Packaging) Regulations, 2018', true, 88, 'active'),

('rule-fssai-02', 'FSSAI-VEG-SYMBOL', 'Vegetarian / Non-Vegetarian Symbol', 'FSSAI Food Safety Labelling',
 'Vegetarian food must carry a green filled circle inside a green square; non-vegetarian food must carry a brown filled triangle inside a brown square, displayed prominently on the principal display panel.',
 'food_and_beverages_only', 'PRESENCE', NULL,
 'Food Safety and Standards (Labelling and Display) Regulations, 2020', 'https://www.fssai.gov.in', 'Regulation 5(4) – Declaration Regarding Veg or Non-Veg',
 '2022-07-01', '2026.1', 'Read with FSS Act, 2006 and FSS (Packaging) Regulations, 2018', true, 84, 'active'),

('rule-fssai-03', 'FSSAI-INGREDIENTS', 'List of Ingredients (Descending Order)', 'FSSAI Food Safety Labelling',
 'A complete list of ingredients must be declared in descending order of their composition by weight or volume at the time of manufacture, including declared food additives.',
 'food_and_beverages_only', 'PRESENCE', NULL,
 'Food Safety and Standards (Labelling and Display) Regulations, 2020', 'https://www.fssai.gov.in', 'Regulation 5(2) – List of Ingredients',
 '2022-07-01', '2026.1', 'Read with FSS Act, 2006 and FSS (Packaging) Regulations, 2018', true, 80, 'active'),

('rule-fssai-04', 'FSSAI-NUTRITION', 'Nutritional Information Panel', 'FSSAI Food Safety Labelling',
 'Nutritional information must declare Energy (kcal), Protein, Carbohydrate, Total Sugars & Added Sugars, Total Fat, Saturated Fat, Trans Fat and Sodium per 100 g / 100 ml and per serve.',
 'food_and_beverages_only', 'PRESENCE', NULL,
 'Food Safety and Standards (Labelling and Display) Regulations, 2020', 'https://www.fssai.gov.in', 'Regulation 5(3) – Nutritional Information',
 '2022-07-01', '2026.1', 'Read with FSS Act, 2006 and FSS (Packaging) Regulations, 2018', true, 78, 'active'),

('rule-fssai-05', 'FSSAI-EXPIRY', 'Use By / Expiry / Best Before Date', 'FSSAI Food Safety Labelling',
 'The "Use By" / "Expiry" date (and "Best Before" where applicable) must be declared on the label in addition to the date of manufacture or packing.',
 'food_and_beverages_only', 'DATE', NULL,
 'Food Safety and Standards (Labelling and Display) Regulations, 2020', 'https://www.fssai.gov.in', 'Regulation 5(10) – Date Marking (Expiry / Use By)',
 '2022-07-01', '2026.1', 'Read with FSS Act, 2006 and FSS (Packaging) Regulations, 2018', true, 76, 'active'),

('rule-fssai-06', 'FSSAI-ALLERGEN', 'Allergen Declaration', 'FSSAI Food Safety Labelling',
 'Presence of allergens must be declared — cereals containing gluten, crustaceans, milk, eggs, fish, peanuts, tree nuts, soy and sulphites (≥10 mg/kg). Exempt where the observed ingredient list contains none of the statutory allergens.',
 'food_and_beverages_only', 'PRESENCE', NULL,
 'Food Safety and Standards (Labelling and Display) Regulations, 2020', 'https://www.fssai.gov.in', 'Regulation 5(14) – Declaration Regarding Food Allergen',
 '2022-07-01', '2026.1', 'Read with FSS Act, 2006 and FSS (Packaging) Regulations, 2018', true, 72, 'active'),

('rule-fssai-07', 'FSSAI-BATCH', 'Batch / Lot / Code Number', 'FSSAI Food Safety Labelling',
 'A batch number, lot number or code number identifying the production batch must be declared on the package for traceability and recall.',
 'food_and_beverages_only', 'PRESENCE', NULL,
 'Food Safety and Standards (Labelling and Display) Regulations, 2020', 'https://www.fssai.gov.in', 'Regulation 5(9) – Lot / Code / Batch Identification',
 '2022-07-01', '2026.1', 'Read with FSS Act, 2006 and FSS (Packaging) Regulations, 2018', true, 68, 'active')
ON CONFLICT (id) DO UPDATE SET
  rule_id                 = EXCLUDED.rule_id,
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
  updated_at              = timezone('utc', now());

-- 2. FSSAI Statutory Exemptions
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

-- 3. FSSAI Rule Applicability (FOOD & BEVERAGES)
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
