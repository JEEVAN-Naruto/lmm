-- =========================================================================
-- LEGAL METROLOGY PACKAGED COMMODITY COMPLIANCE — SUPABASE MIGRATION
-- Project ref: gjkfnomtsylkmjyastbp
--
-- HOW TO RUN
--   Open your dashboard -> SQL Editor -> paste THIS ENTIRE FILE -> Run.
--   Idempotent: safe to run more than once.
--
-- NOTE (important):
--   * Primary keys are TEXT because the app generates ids like 'prod-<Date.now()>'.
--     The old schema.sql used UUID ids — those would REJECT real writes.
--   * This migration is stricter than schema.sql and is the one that matches
--     what the app (dataService.ts) actually inserts/queries.
--   * The service_role / secret key stays server-side. The browser only uses
--     the publishable (anon) key.
-- =========================================================================

-- ---------------------------------------------------------------------------
-- EXTENSIONS
-- ---------------------------------------------------------------------------
create extension if not exists "uuid-ossp";
create extension if not exists pgcrypto;  -- crypt()/gen_salt() for auth users

-- ---------------------------------------------------------------------------
-- 1. PROFILES  (linked to auth.users; needed for login)
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id            text primary key default ('prof-' || gen_random_uuid()),
  auth_user_id  text,                       -- auth.users.id (uuid, stored as text)
  full_name     text not null,
  employee_id   text unique not null,
  role          text not null default 'inspector' check (role in ('inspector','admin')),
  department    text not null default 'Legal Metrology Department',
  designation   text not null default 'Inspector (Legal Metrology)',
  is_active     boolean not null default true,
  email         text unique,                -- note: added column (app expects it)
  created_at    timestamptz not null default timezone('utc', now()),
  updated_at    timestamptz not null default timezone('utc', now())
);

-- ---------------------------------------------------------------------------
-- 2. COMMODITY CATEGORIES
-- ---------------------------------------------------------------------------
create table if not exists public.commodity_categories (
  id          text primary key,
  name        text not null,
  code        text not null,
  parent_id   text,
  description text,
  active      boolean not null default true,
  created_at  timestamptz not null default timezone('utc', now())
);

-- ---------------------------------------------------------------------------
-- 3. PRODUCTS
-- ---------------------------------------------------------------------------
create table if not exists public.products (
  id                  text primary key,
  product_name        text not null,
  brand               text not null,
  category            text not null,
  subcategory         text not null,
  description         text,
  barcode             text unique not null,
  gtin                text,
  country_of_origin   text not null,
  manufacturer        text not null,
  manufacturer_address text not null,
  packer              text not null,
  importer            text,
  net_quantity        text not null,
  unit                text not null,
  mrp                 numeric(10,2) not null,
  consumer_care       text not null,
  label_version       text not null default '1.0',
  verification_status text not null default 'demo_data',
  created_at          timestamptz not null default timezone('utc', now()),
  updated_at          timestamptz not null default timezone('utc', now())
);

-- ---------------------------------------------------------------------------
-- 4. LEGAL RULES
-- ---------------------------------------------------------------------------
create table if not exists public.legal_rules (
  id                     text primary key,
  rule_id                text unique not null,
  rule_name              text not null,
  category               text not null,
  requirement            text not null,
  applicability_condition text not null,
  validation_type        text not null default 'presence',
  validation_expression  text,
  source_document        text not null,
  source_url             text,
  source_section         text not null default '',
  effective_from         date not null,
  effective_to           date,
  version                text not null default '1.0',
  amendment_reference    text,
  active                 boolean not null default true,
  priority               integer not null default 50,
  verification_status    text not null default 'verified',
  created_at             timestamptz not null default timezone('utc', now()),
  updated_at             timestamptz not null default timezone('utc', now())
);

-- ---------------------------------------------------------------------------
-- 5. RULE EXEMPTIONS
-- ---------------------------------------------------------------------------
create table if not exists public.rule_exemptions (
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

-- ---------------------------------------------------------------------------
-- 6. RULE APPLICABILITY
-- ---------------------------------------------------------------------------
create table if not exists public.rule_applicability (
  id             text primary key,
  rule_id        text not null,
  category_code  text,
  condition_type text not null,   -- 'category' | 'package_type' | 'net_quantity' | 'origin' | 'channel' | 'custom'
  condition_value text not null,
  priority       integer not null default 0
);

-- ---------------------------------------------------------------------------
-- 7. INSPECTIONS (FKs enable PostgREST joins product:products & inspector:profiles)
-- ---------------------------------------------------------------------------
create table if not exists public.inspections (
  id              text primary key,
  inspection_id   text unique not null,
  inspector_id    text not null references public.profiles(id),
  product_id      text references public.products(id) on delete restrict,
  inspection_date timestamptz not null default timezone('utc', now()),
  status          text not null default 'needs_review',
  compliance_score numeric(5,2) not null default 0,
  notes           text,
  created_at      timestamptz not null default timezone('utc', now()),
  updated_at      timestamptz not null default timezone('utc', now())
);

-- ---------------------------------------------------------------------------
-- 8. INSPECTION IMAGES
-- ---------------------------------------------------------------------------
create table if not exists public.inspection_images (
  id             text primary key,
  inspection_id  text references public.inspections(id) on delete cascade,
  image_url      text not null,
  storage_path   text,
  image_type     text not null default 'front',
  file_name      text,
  mime_type      text,
  file_size      bigint,
  width          integer,
  height         integer,
  quality_warning text,
  uploaded_at    timestamptz not null default timezone('utc', now())
);

-- ---------------------------------------------------------------------------
-- 9. REPORTS
-- ---------------------------------------------------------------------------
create table if not exists public.reports (
  id                    text primary key,
  report_id             text not null,
  inspection_id         text references public.inspections(id) on delete cascade,
  version               integer not null default 1,
  generated_by          text not null,
  generated_by_name     text,
  generated_at          timestamptz not null default timezone('utc', now()),
  file_url_pdf          text,
  file_url_editable     text,
  pdf_storage_path      text,
  editable_storage_path text,
  report_data           jsonb not null default '{}'::jsonb
);

-- =========================================================================
-- GRANTS  (this project did NOT have default privileges set, hence the
--          earlier "permission denied for table ... to anon" errors)
-- =========================================================================
grant usage on schema public to anon, authenticated, service_role;

-- Authenticated users (anyone logged in) get full CRUD.
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage on all sequences in schema public to authenticated;

-- anon gets read-only on the public catalog/reference tables (safe, no secrets)
grant select on public.products to anon;
grant select on public.commodity_categories to anon;
grant select on public.legal_rules to anon;

-- service_role bypasses RLS and is used server-side only.
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant all on all functions in schema public to service_role;

-- ---------------------------------------------------------------------------
-- STORAGE: reports bucket (for generated PDF/DOCX uploads)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('reports', 'reports', true)
on conflict (id) do nothing;

drop policy if exists "public read reports" on storage.objects;
create policy "public read reports" on storage.objects
  for select using (bucket_id = 'reports');

drop policy if exists "authenticated upload reports" on storage.objects;
create policy "authenticated upload reports" on storage.objects
  for insert to authenticated with check (bucket_id = 'reports');

-- ---------------------------------------------------------------------------
-- STORAGE: inspection-images bucket (captured packaging label photos)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('inspection-images', 'inspection-images', true)
on conflict (id) do nothing;

drop policy if exists "public read inspection-images" on storage.objects;
create policy "public read inspection-images" on storage.objects
  for select using (bucket_id = 'inspection-images');

drop policy if exists "authenticated upload inspection-images" on storage.objects;
create policy "authenticated upload inspection-images" on storage.objects
  for insert to authenticated with check (bucket_id = 'inspection-images');

drop policy if exists "authenticated delete inspection-images" on storage.objects;
create policy "authenticated delete inspection-images" on storage.objects
  for delete to authenticated using (bucket_id = 'inspection-images');

-- =========================================================================
-- ROW LEVEL SECURITY
--   - Every logged-in (authenticated) user can read data.
--   - Writes to reference tables & profiles are restricted to admins.
--   - Inspectors can create/update inspections and upload images.
-- =========================================================================
alter table public.profiles              enable row level security;
alter table public.commodity_categories  enable row level security;
alter table public.products              enable row level security;
alter table public.legal_rules           enable row level security;
alter table public.rule_exemptions       enable row level security;
alter table public.rule_applicability    enable row level security;
alter table public.inspections           enable row level security;
alter table public.inspection_images     enable row level security;
alter table public.reports               enable row level security;

-- Helper to detect an active admin (used by the ALL policies below)
create or replace function public.is_admin()
returns boolean language sql security definer stable as $$
  select exists (
    select 1 from public.profiles
    where auth_user_id = auth.uid()::text
      and role = 'admin'
      and is_active = true
  );
$$;

-- PROFILES: all authenticated can read (login needs to find their own); admin writes
drop policy if exists "authenticated read profiles" on public.profiles;
drop policy if exists "admin manage profiles"        on public.profiles;
create policy "authenticated read profiles" on public.profiles for select using (auth.role() = 'authenticated');
create policy "admin manage profiles"        on public.profiles for all    using (public.is_admin()) with check (public.is_admin());

-- COMMODITY CATEGORIES
drop policy if exists "authenticated read categories" on public.commodity_categories;
drop policy if exists "admin manage categories"        on public.commodity_categories;
create policy "authenticated read categories" on public.commodity_categories for select using (auth.role() = 'authenticated');
create policy "admin manage categories"        on public.commodity_categories for all using (public.is_admin()) with check (public.is_admin());

-- PRODUCTS
drop policy if exists "authenticated read products" on public.products;
drop policy if exists "admin manage products"       on public.products;
create policy "authenticated read products" on public.products for select using (auth.role() = 'authenticated');
create policy "admin manage products"       on public.products for all    using (public.is_admin()) with check (public.is_admin());

-- LEGAL RULES
drop policy if exists "authenticated read rules" on public.legal_rules;
drop policy if exists "admin manage rules"       on public.legal_rules;
create policy "authenticated read rules" on public.legal_rules for select using (auth.role() = 'authenticated');
create policy "admin manage rules"       on public.legal_rules for all    using (public.is_admin()) with check (public.is_admin());

-- RULE EXEMPTIONS
drop policy if exists "authenticated read exemptions" on public.rule_exemptions;
drop policy if exists "admin manage exemptions"       on public.rule_exemptions;
create policy "authenticated read exemptions" on public.rule_exemptions for select using (auth.role() = 'authenticated');
create policy "admin manage exemptions"       on public.rule_exemptions for all using (public.is_admin()) with check (public.is_admin());

-- RULE APPLICABILITY
drop policy if exists "authenticated read applicability" on public.rule_applicability;
drop policy if exists "admin manage applicability"       on public.rule_applicability;
create policy "authenticated read applicability" on public.rule_applicability for select using (auth.role() = 'authenticated');
create policy "admin manage applicability"       on public.rule_applicability for all using (public.is_admin()) with check (public.is_admin());

-- INSPECTIONS (inspectors create/update)
drop policy if exists "authenticated read inspections"   on public.inspections;
drop policy if exists "authenticated create inspections" on public.inspections;
drop policy if exists "authenticated update inspections" on public.inspections;
drop policy if exists "admin delete inspections"         on public.inspections;
create policy "authenticated read inspections"   on public.inspections for select using (auth.role() = 'authenticated');
create policy "authenticated create inspections" on public.inspections for insert with check (auth.role() = 'authenticated');
create policy "authenticated update inspections" on public.inspections for update using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');
create policy "admin delete inspections"         on public.inspections for delete using (public.is_admin());

-- INSPECTION IMAGES
drop policy if exists "authenticated read images"   on public.inspection_images;
drop policy if exists "authenticated upload images" on public.inspection_images;
drop policy if exists "authenticated delete images" on public.inspection_images;
create policy "authenticated read images"   on public.inspection_images for select using (auth.role() = 'authenticated');
create policy "authenticated upload images" on public.inspection_images for insert with check (auth.role() = 'authenticated');
create policy "authenticated delete images" on public.inspection_images for delete using (auth.role() = 'authenticated');

-- REPORTS
drop policy if exists "authenticated read reports"   on public.reports;
drop policy if exists "authenticated create reports" on public.reports;
create policy "authenticated read reports"   on public.reports  for select using (auth.role() = 'authenticated');
create policy "authenticated create reports" on public.reports for insert with check (auth.role() = 'authenticated');

-- =========================================================================
-- AUTH USERS (so signInWithPassword has real accounts).
-- Alternative: skip this block and create the 3 users in
-- Dashboard -> Authentication -> Users -> Add user. If you do it in the
-- dashboard, the profiles seeding below still links automatically by email.
-- =========================================================================
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password,
  email_confirmed_at, created_at, updated_at,
  raw_app_meta_data, raw_user_meta_data,
  confirmation_token, recovery_token, email_change_token_new, email_change
)
values
  ('00000000-0000-0000-0000-000000000000'::uuid, gen_random_uuid(), 'authenticated', 'authenticated', 'inspector@legalmetrology.gov.in', crypt('Inspector@2026', gen_salt('bf')), now(), now(), now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000'::uuid, gen_random_uuid(), 'authenticated', 'authenticated', 'admin@legalmetrology.gov.in',       crypt('Admin@2026',       gen_salt('bf')), now(), now(), now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000'::uuid, gen_random_uuid(), 'authenticated', 'authenticated', 'v.rao@legalmetrology.gov.in',       crypt('Vikram@2026',      gen_salt('bf')), now(), now(), now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, '', '', '', '')
on conflict (email) do nothing;

-- =========================================================================
-- SEED: PROFILES (linked by email to the auth.users created above)
-- =========================================================================
insert into public.profiles (id, auth_user_id, full_name, employee_id, role, department, designation, is_active, email)
select 'prof-' || lower(u.id::text), u.id, s.full_name, s.employee_id, s.role, s.department, s.designation, true, s.email
from (values
  ('inspector@legalmetrology.gov.in', 'Rajesh Sharma',    'LM-OFF-2024-042', 'inspector', 'Legal Metrology Department, Central Enforcement Zone', 'Senior Inspector (Legal Metrology)'),
  ('admin@legalmetrology.gov.in',     'Dr. Ananya Verma', 'LM-ADM-2023-005', 'admin',     'Directorate of Legal Metrology, Rules & Standards Division', 'Deputy Controller & System Administrator'),
  ('v.rao@legalmetrology.gov.in',     'Vikramaditya Rao', 'LM-OFF-2024-089', 'inspector', 'Legal Metrology Department, Field Inspection Squad', 'Field Compliance Officer')
) as s(email, full_name, employee_id, role, department, designation)
join auth.users u on u.email = s.email
on conflict (email) do nothing;

-- =========================================================================
-- SEED: COMMODITY CATEGORIES
-- =========================================================================
insert into public.commodity_categories (id, name, code, description, active) values
  ('cat-beverages',  'Beverages',                    'BEVERAGES',                'Packaged drinking water, carbonated drinks, juices, energy drinks, milk & dairy beverages', true),
  ('cat-food',       'Food & Edibles',               'FOOD',                     'Packaged grain, flours, edible oils, biscuits, snacks, confectionery, spices, processed food', true),
  ('cat-personal-care','Personal Care',              'PERSONAL_CARE',            'Soaps, shampoos, hair oils, body washes, skin creams, dental care, hygiene commodities', true),
  ('cat-household',  'Household Products',           'HOUSEHOLD',                'Detergents, dishwashing liquids, surface cleaners, insecticides, air fresheners', true),
  ('cat-cosmetics',  'Cosmetics',                    'COSMETICS',                'Perfumes, deodorants, color cosmetics, face powders, nail polish, lipsticks', true),
  ('cat-electrical', 'Electrical Consumer Goods',    'ELECTRICAL_CONSUMER_GOODS','LED bulbs, extension boards, household appliances, batteries, electronic accessories', true),
  ('cat-stationery', 'Stationery & Office Supplies', 'STATIONERY',               'Pens, notebooks, adhesive tapes, printing papers, markers, office stationery packs', true),
  ('cat-textiles',   'Textiles & Apparel',           'TEXTILES',                 'Pre-packaged garments, hosiery, bedsheets, towels, fabric packages', true),
  ('cat-pharma',     'Pharmaceutical & Healthcare',  'PHARMACEUTICAL_RELATED',   'Over-the-counter health supplements, bandages, disinfectant liquids, medical devices', true),
  ('cat-other',      'Other Packaged Commodities',   'OTHER',                    'General consumer goods and unspecified pre-packaged commodities', true)
on conflict (id) do nothing;

-- =========================================================================
-- SEED: PRODUCTS
-- =========================================================================
insert into public.products (
  id, product_name, brand, category, subcategory, description, barcode, gtin,
  country_of_origin, manufacturer, manufacturer_address, packer, importer,
  net_quantity, unit, mrp, consumer_care, label_version, verification_status
) values
  ('prod-water-500','PureDrop Natural Mineral Packaged Drinking Water (500 mL)','PureDrop','BEVERAGES','Packaged Drinking Water','Pre-packaged purified drinking water with added minerals in recyclable 500 mL PET bottle.','8901030456123','08901030456123','India','PureDrop Beverages India Pvt. Ltd.','Plot No. 45, KIADB Industrial Estate, Ramanagara, Karnataka - 562159','PureDrop Beverages India Pvt. Ltd.','N/A (Domestic)','500','mL',20.00,'Toll Free: 1800-425-9988 / Email: customercare@puredrop.in','2026-v2','verified'),
  ('prod-flour-5kg','GoldenHarvest Whole Wheat Atta / Flour (5 kg)','GoldenHarvest','FOOD','Grains & Flours','100% whole wheat grain stone-ground flour packed in laminated airtight polypack.','8902040789012','08902040789012','India','GoldenHarvest Agro Foods Ltd.','Sector 14, Food Processing Zone, Sonipat, Haryana - 131001','GoldenHarvest Agro Foods Ltd.','N/A','5','kg',265.00,'Contact Manager, Consumer Care: 011-28901234 / feedback@goldenharvest.in','2025-v3','verified'),
  ('prod-soap-125g','NeemCare Ayurvedic Gentle Cleansing Toilet Soap (125 g)','NeemCare','PERSONAL_CARE','Toilet Soaps','Grade 1 TFM 76% vegetable oil toilet soap bar wrapped in stiffened carton packaging.','8903050112233','08903050112233','India','AyurVeda Wellness Products Ltd.','GIDC Estate, Sanand, Ahmedabad, Gujarat - 382110','AyurVeda Wellness Products Ltd.','N/A','125','g',55.00,'Toll Free: 1800-200-7890 / Address: Same as Manufacturer','2026-SOAP-v1','verified'),
  ('prod-led-9w','LuminaTech EcoBright 9W B22 Cool Daylight LED Lamp','LuminaTech','ELECTRICAL_CONSUMER_GOODS','Lighting & Bulbs','Energy efficient 9 Watt B22 base LED bulb packed in corrugated retail paper box.','8904060554433','08904060554433','India','LuminaTech Electronics India Pvt. Ltd.','Electronics Park, Phase 2, Hosur Road, Bangalore, Karnataka - 560100','LuminaTech Electronics India Pvt. Ltd.','N/A','1','N',110.00,'Helpline: 080-49998877 / care@luminatech.co.in','2025-LED-v1','verified'),
  ('prod-detergent-1kg','SuperWash Active Oxy Detergent Washing Powder (1 kg)','SuperWash','HOUSEHOLD','Laundry Detergents','Enzyme-rich washing powder for machine & bucket wash packed in flexible plastic pouch.','8905070998877','08905070998877','India','CleanCare Consumer Products Ltd.','Baddi Industrial Area, Solan, Himachal Pradesh - 173205','CleanCare Consumer Products Ltd.','N/A','1','kg',140.00,'Toll Free: 1800-111-2233 / email: support@cleancare.in','2026-v1','verified')
on conflict (barcode) do nothing;

-- =========================================================================
-- SEED: LEGAL RULES (Legal Metrology (Packaged Commodities) Rules, 2011)
-- =========================================================================
insert into public.legal_rules (
  id, rule_id, rule_name, category, requirement, applicability_condition,
  validation_type, validation_expression, source_document, source_section,
  source_url, effective_from, version, amendment_reference, active, priority,
  verification_status
) values
  ('rule-01','LMR-PC-01','Name and Address of Manufacturer/Packer','Manufacturer & Packer Identification','Name and complete postal address of the manufacturer, packer, or importer must be clearly declared on the principal display panel.','all_packaged_commodities','PRESENCE','Manufacturer/Packer name and address with street, locality, city/state, PIN/postal code','Legal Metrology (Packaged Commodities) Rules, 2011','Rule 6(1)(a)','https://consumeraffairs.nic.in/acts-and-rules/legal-metrology','2011-04-01','2024.1','GSR 779(E) dated 02.11.2021',true,100,'verified'),
  ('rule-02','LMR-PC-02','Country of Origin Declaration','Country of Origin','Country of origin or manufacturer must be explicitly declared on imported and domestic pre-packaged commodities.','all_packaged_commodities','PRESENCE','Country of origin text','Legal Metrology (Packaged Commodities) Amendment Rules, 2018','Rule 6(1)(aa)','https://consumeraffairs.nic.in/acts-and-rules/legal-metrology','2018-01-01','2024.1',null,true,90,'verified'),
  ('rule-03','LMR-PC-03','Net Quantity Declaration with Standard Metric Units','Quantity','Net quantity must be declared in terms of the standard unit of weight or measure (g, kg, mL, L) with minimum specified font height.','liquid_and_solid_packages','NUMERIC','Net quantity value + unit','Legal Metrology (Packaged Commodities) Rules, 2011','Rule 6(1)(b) & Rule 7','https://consumeraffairs.nic.in/acts-and-rules/legal-metrology','2011-04-01','2024.1',null,true,80,'verified'),
  ('rule-04','LMR-PC-04','Maximum Retail Price (MRP) Declaration (Inclusive of all taxes)','Pricing','Retail sale price of the package in standard format: "MRP Rs. / INR xx.xx (incl. of all taxes)".','all_retail_commodities','MRP','MRP format','Legal Metrology (Packaged Commodities) Rules, 2011','Rule 6(1)(e)','https://consumeraffairs.nic.in/acts-and-rules/legal-metrology','2011-04-01','2024.1',null,true,85,'verified'),
  ('rule-05','LMR-PC-05','Date of Manufacture / Packaging / Import','Dates & Batch','The month and year in which the commodity is manufactured or pre-packed or imported must be stated.','all_packaged_commodities','DATE','Month/Year date','Legal Metrology (Packaged Commodities) Rules, 2011','Rule 6(1)(d)','https://consumeraffairs.nic.in/acts-and-rules/legal-metrology','2011-04-01','2024.1',null,true,75,'verified'),
  ('rule-06','LMR-PC-06','Consumer Care Contact Details','Consumer Care','Name, address, telephone number, and email address of the person or office who can be contacted in case of consumer complaints.','all_packaged_commodities','PRESENCE','Consumer care name/phone/email','Legal Metrology (Packaged Commodities) Rules, 2011','Rule 6(2)','https://consumeraffairs.nic.in/acts-and-rules/legal-metrology','2011-04-01','2024.1',null,true,70,'verified')
on conflict (rule_id) do nothing;

-- =========================================================================
-- DONE.  Verify with:
--   select count(*) from public.profiles;
--   select count(*) from public.products;
--   select count(*) from public.commodity_categories;
--   select count(*) from public.legal_rules;
-- =========================================================================

