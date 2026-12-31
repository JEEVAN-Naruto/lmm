-- =========================================================================
-- Truth_in v2: chain of custody, inspection workflow and least-privilege RLS
--
-- Run AFTER migration.sql, in Dashboard -> SQL Editor. Safe to run again.
--
-- What it changes
--   * inspections / images gain the v2 columns the app writes
--   * audit_log: append-only and hash-chained by the database itself
--   * finalized inspections, their photos and all originals become immutable
--   * officers see and change only their own work; admins can read everything
--   * evidence and report buckets become private (the app uses signed links)
-- =========================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- columns
alter table public.inspections
  add column if not exists workflow_state     text,
  add column if not exists premise            jsonb,
  add column if not exists tamper_checklist   jsonb,
  add column if not exists extraction_result  jsonb,
  add column if not exists evaluation_results jsonb,
  add column if not exists compliance_summary jsonb,
  add column if not exists finalized_at       timestamptz,
  add column if not exists finalized_by       text;
alter table public.inspection_images add column if not exists capture jsonb;
alter table public.legal_rules       add column if not exists rulepack_id text;

-- The app links photos and reports by the readable number (LM-2026-000001), not by the row id.
alter table public.inspection_images drop constraint if exists inspection_images_inspection_id_fkey;
alter table public.reports           drop constraint if exists reports_inspection_id_fkey;
alter table public.inspection_images add constraint inspection_images_inspection_id_fkey
  foreign key (inspection_id) references public.inspections(inspection_id) on delete restrict;
alter table public.reports add constraint reports_inspection_id_fkey
  foreign key (inspection_id) references public.inspections(inspection_id) on delete restrict;

-- ---------------------------------------------------------------- helpers
create or replace function public.my_profile_id()
returns text language sql security definer stable set search_path = public as $$
  select id from public.profiles where auth_user_id = auth.uid()::text and is_active limit 1;
$$;

create or replace function public.owns_inspection(p_inspection_id text)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (
    select 1 from public.inspections
    where inspection_id = p_inspection_id and inspector_id = public.my_profile_id()
  );
$$;

-- -------------------------------------------------------------- audit log
create table if not exists public.audit_log (
  seq             bigint generated always as identity primary key,
  event_id        text not null unique,
  inspection_id   text not null,
  event_type      text not null,
  inspector_id    text not null,
  payload         jsonb not null default '{}'::jsonb,
  client_time_utc timestamptz not null,
  recorded_at_utc timestamptz not null,
  recorded_at_ist text not null,
  payload_sha256  text not null,
  prev_hash       text not null,
  entry_hash      text not null
);
create index if not exists idx_audit_inspection on public.audit_log(inspection_id, seq);

create or replace function public.audit_entry_hash(a public.audit_log)
returns text language sql immutable set search_path = public, extensions as $$
  select encode(digest(concat_ws('|', a.prev_hash, a.event_id, a.inspection_id, a.event_type, a.inspector_id,
    extract(epoch from a.client_time_utc)::text, extract(epoch from a.recorded_at_utc)::text, a.recorded_at_ist, a.payload_sha256), 'sha256'), 'hex');
$$;

-- Clients supply the event; the database supplies time, hashes and position. Nothing a client sends for those survives.
create or replace function public.audit_log_seal()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  perform pg_advisory_xact_lock(hashtext('public.audit_log'));
  new.recorded_at_utc := clock_timestamp();
  new.recorded_at_ist := to_char(new.recorded_at_utc at time zone 'Asia/Kolkata', 'YYYY-MM-DD"T"HH24:MI:SS.MS') || '+05:30';
  new.payload_sha256  := encode(digest(new.payload::text, 'sha256'), 'hex');
  new.prev_hash       := coalesce((select entry_hash from public.audit_log order by seq desc limit 1), repeat('0', 64));
  new.entry_hash      := public.audit_entry_hash(new);
  return new;
end $$;
drop trigger if exists audit_log_seal on public.audit_log;
create trigger audit_log_seal before insert on public.audit_log
  for each row execute function public.audit_log_seal();

create or replace function public.refuse_change()
returns trigger language plpgsql as $$
begin
  raise exception '% is append-only', tg_table_name using errcode = 'insufficient_privilege';
end $$;
drop trigger if exists audit_log_append_only on public.audit_log;
create trigger audit_log_append_only before update or delete on public.audit_log
  for each row execute function public.refuse_change();
drop trigger if exists audit_log_no_truncate on public.audit_log;
create trigger audit_log_no_truncate before truncate on public.audit_log
  for each statement execute function public.refuse_change();

create or replace function public.verify_audit_log()
returns table (valid boolean, entries bigint, head_hash text, broken_at_seq bigint)
language plpgsql security definer stable set search_path = public, extensions as $$
declare r public.audit_log; prev text := repeat('0', 64); n bigint := 0;
begin
  for r in select * from public.audit_log order by seq loop
    n := n + 1;
    if r.prev_hash <> prev
       or r.payload_sha256 <> encode(digest(r.payload::text, 'sha256'), 'hex')
       or r.entry_hash <> public.audit_entry_hash(r) then
      return query select false, n, prev, r.seq; return;
    end if;
    prev := r.entry_hash;
  end loop;
  return query select true, n, prev, null::bigint;
end $$;

-- ------------------------------------------------------------- immutability
create or replace function public.lock_finalized_inspection()
returns trigger language plpgsql as $$
begin
  if old.finalized_at is not null then
    if tg_op = 'UPDATE' and new.finalized_at = old.finalized_at then
      return null; -- a resend of the finalizing save: keep the sealed row exactly as it is
    end if;
    raise exception 'Inspection % is finalized', old.inspection_id using errcode = 'insufficient_privilege';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists lock_finalized_inspection on public.inspections;
create trigger lock_finalized_inspection before update or delete on public.inspections
  for each row execute function public.lock_finalized_inspection();

create or replace function public.guard_inspection_image()
returns trigger language plpgsql security definer set search_path = public as $$
declare target text := case when tg_op = 'INSERT' then new.inspection_id else old.inspection_id end;
begin
  if exists (select 1 from public.inspections where inspection_id = target and finalized_at is not null) then
    raise exception 'Inspection % is finalized', target using errcode = 'insufficient_privilege';
  end if;
  if tg_op = 'UPDATE' and (
       new.id is distinct from old.id or new.inspection_id is distinct from old.inspection_id
       or new.storage_path is distinct from old.storage_path or new.uploaded_at is distinct from old.uploaded_at
       or (new.capture - 'physically_illegible') is distinct from (old.capture - 'physically_illegible')) then
    raise exception 'The original photo and its capture facts cannot be changed' using errcode = 'insufficient_privilege';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists guard_inspection_image on public.inspection_images;
create trigger guard_inspection_image before insert or update or delete on public.inspection_images
  for each row execute function public.guard_inspection_image();

-- ---------------------------------------------------------------------- RLS
alter table public.audit_log enable row level security;
revoke all on public.audit_log from anon, authenticated;
grant select, insert on public.audit_log to authenticated;
revoke execute on function public.verify_audit_log() from public, anon;
grant execute on function public.verify_audit_log() to authenticated;

drop policy if exists "read own audit"   on public.audit_log;
drop policy if exists "append own audit" on public.audit_log;
create policy "read own audit" on public.audit_log for select to authenticated
  using (inspector_id = public.my_profile_id() or public.is_admin());
create policy "append own audit" on public.audit_log for insert to authenticated
  with check (inspector_id = public.my_profile_id());

drop policy if exists "authenticated read inspections"   on public.inspections;
drop policy if exists "authenticated create inspections" on public.inspections;
drop policy if exists "authenticated update inspections" on public.inspections;
drop policy if exists "admin delete inspections"         on public.inspections;
drop policy if exists "read own inspections"             on public.inspections;
drop policy if exists "create own inspections"           on public.inspections;
drop policy if exists "update own open inspections"      on public.inspections;
create policy "read own inspections" on public.inspections for select to authenticated
  using (inspector_id = public.my_profile_id() or public.is_admin());
create policy "create own inspections" on public.inspections for insert to authenticated
  with check (inspector_id = public.my_profile_id());
create policy "update own open inspections" on public.inspections for update to authenticated
  using (inspector_id = public.my_profile_id()) with check (inspector_id = public.my_profile_id());

drop policy if exists "authenticated read images"   on public.inspection_images;
drop policy if exists "authenticated upload images" on public.inspection_images;
drop policy if exists "authenticated delete images" on public.inspection_images;
drop policy if exists "read own images"             on public.inspection_images;
drop policy if exists "add own images"              on public.inspection_images;
drop policy if exists "relabel own images"          on public.inspection_images;
drop policy if exists "remove own images"           on public.inspection_images;
create policy "read own images" on public.inspection_images for select to authenticated
  using (public.owns_inspection(inspection_id) or public.is_admin());
create policy "add own images" on public.inspection_images for insert to authenticated
  with check (public.owns_inspection(inspection_id));
create policy "relabel own images" on public.inspection_images for update to authenticated
  using (public.owns_inspection(inspection_id)) with check (public.owns_inspection(inspection_id));
create policy "remove own images" on public.inspection_images for delete to authenticated
  using (public.owns_inspection(inspection_id));

drop policy if exists "authenticated read reports"   on public.reports;
drop policy if exists "authenticated create reports" on public.reports;
drop policy if exists "read own reports"             on public.reports;
drop policy if exists "create own reports"           on public.reports;
create policy "read own reports" on public.reports for select to authenticated
  using (public.owns_inspection(inspection_id) or public.is_admin());
create policy "create own reports" on public.reports for insert to authenticated
  with check (public.owns_inspection(inspection_id) and generated_by = public.my_profile_id());

-- ------------------------------------------------------------------ storage
-- Paths are "inspection-images/<inspection number>/..." and "reports/<inspection number>/...".
-- There is no update or delete policy, so an uploaded original can never be replaced or removed.
update storage.buckets set public = false where id in ('inspection-images', 'reports');
drop policy if exists "public read reports"                    on storage.objects;
drop policy if exists "public read inspection-images"          on storage.objects;
drop policy if exists "authenticated upload reports"           on storage.objects;
drop policy if exists "authenticated upload inspection-images" on storage.objects;
drop policy if exists "authenticated delete inspection-images" on storage.objects;
drop policy if exists "read own evidence"                      on storage.objects;
drop policy if exists "add own evidence"                       on storage.objects;
create policy "read own evidence" on storage.objects for select to authenticated
  using (bucket_id in ('inspection-images', 'reports')
         and (public.owns_inspection(split_part(name, '/', 2)) or public.is_admin()));
create policy "add own evidence" on storage.objects for insert to authenticated
  with check (bucket_id in ('inspection-images', 'reports') and public.owns_inspection(split_part(name, '/', 2)));

-- ------------------------------------------------------------ rulepacks
-- Same content as src/supabase/seedData.ts. Rules an admin switched off stay off.
-- The LMR-PC-* rows from migration.sql are not understood by the rules engine and cite wrong clauses; they are kept but retired.
update public.legal_rules set active = false, verification_status = 'superseded' where rule_id like 'LMR-PC-%';

insert into public.legal_rules (id, rule_id, rule_name, category, requirement, applicability_condition, validation_type, validation_expression, source_document, source_section, source_url, effective_from, version, rulepack_id, amendment_reference, active, priority, verification_status) values
  ('lm-pc-r06-mfr-v1', 'LM-PC-R06-MFR', 'Name & Complete Address of Manufacturer / Packer / Importer', 'Manufacturer & Packer Identification', 'Every package shall bear the name and complete address of the manufacturer, or where the manufacturer is not the packer, of the manufacturer and packer, and for any imported package the name and address of the importer. Food articles follow the equivalent FSS labelling requirement.', 'all_packaged_commodities', 'PRESENCE', null, 'Legal Metrology (Packaged Commodities) Rules, 2011', 'Rule 6(1)(a) & Rule 10 (food articles: FSS Labelling Reg. 5(6))', 'https://consumeraffairs.nic.in/acts-and-rules/legal-metrology', '2011-04-01', '1.0', 'lmpc_2011_amd2023_v1.0', null, true, 100, 'verified'),
  ('lm-pc-r06-common-name-v1', 'LM-PC-R06-COMMON-NAME', 'Generic or Common Name of the Commodity', 'Product Identity', 'The common or generic name of the commodity contained in the package shall be mentioned on the package.', 'all_packaged_commodities', 'PRESENCE', null, 'Legal Metrology (Packaged Commodities) Rules, 2011', 'Rule 6(1)(b)', 'https://consumeraffairs.nic.in/acts-and-rules/legal-metrology', '2011-04-01', '1.0', 'lmpc_2011_amd2023_v1.0', null, true, 95, 'verified'),
  ('lm-pc-r06-qty-v1', 'LM-PC-R06-QTY', 'Net Quantity in Standard Units', 'Quantity & Standard Units', 'Net quantity shall be declared in standard units of weight, measure or number: grams or millilitres below one kilogram or litre, kilograms or litres above. The declaration shall not carry any expression that gives an exaggerated, misleading or inadequate impression of the quantity.', 'all_packaged_commodities', 'UNIT', null, 'Legal Metrology (Packaged Commodities) Rules, 2011', 'Rule 6(1)(c) read with Rules 11, 12(6) & 13', 'https://consumeraffairs.nic.in/acts-and-rules/legal-metrology', '2011-04-01', '1.0', 'lmpc_2011_amd2023_v1.0', null, true, 90, 'verified'),
  ('lm-pc-r06-mrp-v1', 'LM-PC-R06-MRP', 'Maximum Retail Price (Inclusive of all taxes)', 'Pricing & Taxation', 'The retail sale price of the package shall clearly indicate that it is the maximum retail price inclusive of all taxes, in Indian currency.', 'all_packaged_commodities', 'MRP', null, 'Legal Metrology (Packaged Commodities) Rules, 2011', 'Rule 6(1)(e)', 'https://consumeraffairs.nic.in/acts-and-rules/legal-metrology', '2011-04-01', '1.0', 'lmpc_2011_amd2023_v1.0', null, true, 85, 'verified'),
  ('lm-pc-r06-date-v1', 'LM-PC-R06-DATE', 'Month and Year of Manufacture', 'Date Marking', 'The month and year in which the commodity is manufactured shall be mentioned on the package. Food articles follow the FSS date marking requirement.', 'all_packaged_commodities', 'DATE', null, 'Legal Metrology (Packaged Commodities) Rules, 2011', 'Rule 6(1)(d) (food articles: FSS Labelling Reg. 5(10))', 'https://consumeraffairs.nic.in/acts-and-rules/legal-metrology', '2011-04-01', '1.0', 'lmpc_2011_amd2023_v1.0', null, true, 80, 'verified'),
  ('lm-pc-r06-care-v1', 'LM-PC-R06-CARE', 'Consumer Complaint Contact Details', 'Consumer Protection', 'Every package shall bear the name, address, telephone number and e-mail address of the person or office that can be contacted in case of consumer complaints.', 'all_packaged_commodities', 'PRESENCE', null, 'Legal Metrology (Packaged Commodities) Rules, 2011', 'Rule 6(2)', 'https://consumeraffairs.nic.in/acts-and-rules/legal-metrology', '2011-04-01', '1.0', 'lmpc_2011_amd2023_v1.0', null, true, 75, 'verified'),
  ('lm-pc-r06-origin-v1', 'LM-PC-R06-ORIGIN', 'Country of Origin (Imported Products)', 'Origin Declarations', 'The name of the country of origin or manufacture or assembly shall be mentioned on the package in case of imported products.', 'all_packaged_commodities', 'PRESENCE', null, 'Legal Metrology (Packaged Commodities) Rules, 2011', 'Rule 6(1)(aa)', 'https://consumeraffairs.nic.in/acts-and-rules/legal-metrology', '2018-01-01', '1.0', 'lmpc_2011_amd2023_v1.0', 'GSR 629(E) dated 23.06.2017', true, 70, 'verified'),
  ('lm-pc-r06-usp-v1', 'LM-PC-R06-USP', 'Unit Sale Price (USP)', 'Pricing & Taxation', 'The unit sale price in rupees, rounded to two decimal places, shall be declared per gram or millilitre below one kilogram or litre, per kilogram or litre above, or per number. Not required where the retail sale price equals the unit sale price.', 'unit_sale_price_applicability', 'TEXT_MATCH', null, 'Legal Metrology (Packaged Commodities) Rules, 2011', 'Rule 6(11)', 'https://consumeraffairs.nic.in/acts-and-rules/legal-metrology', '2024-01-01', '1.0', 'lmpc_2011_amd2023_v1.0', 'GSR 226(E) dated 28.03.2022', true, 65, 'verified'),
  ('lm-pc-r06-importer-v1', 'LM-PC-R06-IMPORTER', 'Importer Name & Address (Imported Products)', 'Manufacturer & Packer Identification', 'Every imported package shall bear the name and complete address of the importer in India.', 'imported_commodities_only', 'PRESENCE', null, 'Legal Metrology (Packaged Commodities) Rules, 2011', 'Rule 6(1)(a) & Rule 10(1)', 'https://consumeraffairs.nic.in/acts-and-rules/legal-metrology', '2011-04-01', '1.0', 'lmpc_2011_amd2023_v1.0', null, true, 69, 'verified'),
  ('lm-pc-date-logic-v1', 'LM-PC-DATE-LOGIC', 'Date Declarations Are Possible', 'Date Marking', 'Declared dates shall be true: manufacture cannot be later than the inspection, and expiry cannot be on or before manufacture.', 'all_packaged_commodities', 'CONDITIONAL', null, 'Legal Metrology (Packaged Commodities) Rules, 2011', 'Rule 6(1)(d) & (da)', 'https://consumeraffairs.nic.in/acts-and-rules/legal-metrology', '2011-04-01', '1.0', 'lmpc_2011_amd2023_v1.0', null, true, 64, 'verified'),
  ('lm-pc-r18-tamper-v1', 'LM-PC-R18-TAMPER', 'No Altered Price, Covering Sticker or Damaged Declaration', 'Physical Condition', 'No dealer or other person shall obliterate, smudge or alter the retail sale price. Individual stickers shall not alter or make a required declaration, except a lower MRP that leaves the original visible. Declarations shall be legible and prominent.', 'all_packaged_commodities', 'MANUAL_REVIEW', null, 'Legal Metrology (Packaged Commodities) Rules, 2011', 'Rules 18(5), 18(6), 6(3) & 9(1)(a)', 'https://consumeraffairs.nic.in/acts-and-rules/legal-metrology', '2011-04-01', '1.0', 'lmpc_2011_amd2023_v1.0', null, true, 60, 'verified'),
  ('fssai-license-v1', 'FSSAI-LICENSE', 'FSSAI Logo & 14-digit Licence / Registration Number', 'FSSAI Food Safety Labelling', 'The FSSAI logo and the 14-digit FSSAI licence or registration number of the manufacturer / brand owner must be displayed on the label.', 'food_and_beverages_only', 'TEXT_MATCH', '(\d[\s-]?){13}\d', 'Food Safety and Standards (Labelling and Display) Regulations, 2020', 'Regulation 5(7) – FSSAI Logo and License Number', 'https://www.fssai.gov.in', '2022-07-01', '1.0', 'fssai_2020_v1.0', 'Read with FSS Act, 2006 and FSS (Packaging) Regulations, 2018', true, 88, 'active'),
  ('fssai-veg-symbol-v1', 'FSSAI-VEG-SYMBOL', 'Vegetarian / Non-Vegetarian Symbol', 'FSSAI Food Safety Labelling', 'Vegetarian food must carry a green filled circle inside a green square; non-vegetarian food must carry a brown filled triangle inside a brown square, displayed prominently on the principal display panel.', 'food_and_beverages_only', 'PRESENCE', null, 'Food Safety and Standards (Labelling and Display) Regulations, 2020', 'Regulation 5(4) – Declaration Regarding Veg or Non-Veg', 'https://www.fssai.gov.in', '2022-07-01', '1.0', 'fssai_2020_v1.0', 'Read with FSS Act, 2006 and FSS (Packaging) Regulations, 2018', true, 84, 'active'),
  ('fssai-ingredients-v1', 'FSSAI-INGREDIENTS', 'List of Ingredients (Descending Order)', 'FSSAI Food Safety Labelling', 'A complete list of ingredients must be declared in descending order of their composition by weight or volume at the time of manufacture, including declared food additives.', 'food_and_beverages_only', 'PRESENCE', null, 'Food Safety and Standards (Labelling and Display) Regulations, 2020', 'Regulation 5(2) – List of Ingredients', 'https://www.fssai.gov.in', '2022-07-01', '1.0', 'fssai_2020_v1.0', 'Read with FSS Act, 2006 and FSS (Packaging) Regulations, 2018', true, 80, 'active'),
  ('fssai-nutrition-v1', 'FSSAI-NUTRITION', 'Nutritional Information Panel', 'FSSAI Food Safety Labelling', 'Nutritional information must declare Energy (kcal), Protein, Carbohydrate, Total Sugars & Added Sugars, Total Fat, Saturated Fat, Trans Fat and Sodium per 100 g / 100 ml and per serve.', 'food_and_beverages_only', 'PRESENCE', null, 'Food Safety and Standards (Labelling and Display) Regulations, 2020', 'Regulation 5(3) – Nutritional Information', 'https://www.fssai.gov.in', '2022-07-01', '1.0', 'fssai_2020_v1.0', 'Read with FSS Act, 2006 and FSS (Packaging) Regulations, 2018', true, 78, 'active'),
  ('fssai-expiry-v1', 'FSSAI-EXPIRY', 'Use By / Expiry / Best Before Date', 'FSSAI Food Safety Labelling', 'The "Use By" / "Expiry" date (and "Best Before" where applicable) must be declared on the label in addition to the date of manufacture or packing.', 'food_and_beverages_only', 'DATE', null, 'Food Safety and Standards (Labelling and Display) Regulations, 2020', 'Regulation 5(10) – Date Marking (Expiry / Use By)', 'https://www.fssai.gov.in', '2022-07-01', '1.0', 'fssai_2020_v1.0', 'Read with FSS Act, 2006 and FSS (Packaging) Regulations, 2018', true, 76, 'active'),
  ('fssai-allergen-v1', 'FSSAI-ALLERGEN', 'Allergen Declaration', 'FSSAI Food Safety Labelling', 'Presence of allergens must be declared — cereals containing gluten, crustaceans, milk, eggs, fish, peanuts, tree nuts, soy and sulphites (≥10 mg/kg). Exempt where the observed ingredient list contains none of the statutory allergens.', 'food_and_beverages_only', 'PRESENCE', null, 'Food Safety and Standards (Labelling and Display) Regulations, 2020', 'Regulation 5(14) – Declaration Regarding Food Allergen', 'https://www.fssai.gov.in', '2022-07-01', '1.0', 'fssai_2020_v1.0', 'Read with FSS Act, 2006 and FSS (Packaging) Regulations, 2018', true, 72, 'active'),
  ('fssai-batch-v1', 'FSSAI-BATCH', 'Batch / Lot / Code Number', 'FSSAI Food Safety Labelling', 'A batch number, lot number or code number identifying the production batch must be declared on the package for traceability and recall.', 'food_and_beverages_only', 'PRESENCE', null, 'Food Safety and Standards (Labelling and Display) Regulations, 2020', 'Regulation 5(9) – Lot / Code / Batch Identification', 'https://www.fssai.gov.in', '2022-07-01', '1.0', 'fssai_2020_v1.0', 'Read with FSS Act, 2006 and FSS (Packaging) Regulations, 2018', true, 68, 'active'),
  ('fssai-expired-stock-v1', 'FSSAI-EXPIRED-STOCK', 'Food Not Past Its Use By / Expiry Date', 'FSSAI Food Safety Labelling', 'Food past its "Use by" or "Expiry" date shall not be sold or distributed for human consumption.', 'food_and_beverages_only', 'CONDITIONAL', null, 'Food Safety and Standards (Labelling and Display) Regulations, 2020', 'Regulation 2(1)(u) read with Regulation 5(10)', 'https://www.fssai.gov.in', '2022-07-01', '1.0', 'fssai_2020_v1.0', 'Read with FSS Act, 2006 and FSS (Packaging) Regulations, 2018', true, 74, 'active')
on conflict (rule_id) do update set
  rule_name = excluded.rule_name, category = excluded.category, requirement = excluded.requirement, applicability_condition = excluded.applicability_condition, validation_type = excluded.validation_type, validation_expression = excluded.validation_expression, source_document = excluded.source_document, source_section = excluded.source_section, source_url = excluded.source_url, effective_from = excluded.effective_from, version = excluded.version, rulepack_id = excluded.rulepack_id, amendment_reference = excluded.amendment_reference, priority = excluded.priority, verification_status = excluded.verification_status;

insert into public.rule_exemptions (id, rule_id, condition, description, source_document, source_section, effective_from, active) values
  ('ex-01', 'LM-PC-*', 'small_package_10g_or_10ml', 'The Rules do not apply where the net weight or measure is 10 g or 10 mL or less, except tobacco, tobacco products and pan masala.', 'Legal Metrology (Packaged Commodities) Rules, 2011', 'Rule 26(a)', '2011-04-01', true),
  ('ex-02', 'LM-PC-*', 'institutional_or_industrial_consumer', 'Chapter II does not apply to packaged commodities meant for industrial or institutional consumers.', 'Legal Metrology (Packaged Commodities) Rules, 2011', 'Rule 3(c)', '2011-04-01', true),
  ('ex-03', 'LM-PC-*', 'bulk_package_above_25kg_or_25l', 'Chapter II does not apply to packages above 25 kg or 25 L, or to cement, fertiliser and farm produce in bags above 50 kg.', 'Legal Metrology (Packaged Commodities) Rules, 2011', 'Rule 3(a) & (b)', '2011-04-01', true),
  ('ex-fssai-01', 'FSSAI-NUTRITION', 'single_ingredient_unmodified_food_or_drinking_water', 'Single-ingredient foods with no added nutrients or additives — such as plain packaged drinking water, natural mineral water, raw unblended tea/coffee, and whole single spices — are exempt from mandatory Nutritional Information declaration under Regulation 5(3).', 'Food Safety and Standards (Labelling and Display) Regulations, 2020', 'Regulation 5(3) – Nutritional Information', '2022-07-01', true),
  ('ex-fssai-02', 'FSSAI-NUTRITION', 'small_surface_area_package_up_to_100_sq_cm', 'Food packages with a total surface area of not more than 100 sq cm (not bearing nutrition or health claims) are exempt from mandatory Nutritional Information table declaration under Regulation 5(3) & Regulation 8(1).', 'Food Safety and Standards (Labelling and Display) Regulations, 2020', 'Regulation 5(3) & Regulation 8(1)', '2022-07-01', true),
  ('ex-fssai-03', 'FSSAI-ALLERGEN', 'no_statutory_allergens_in_ingredients', 'Food and beverage products whose observed ingredient list contains none of the statutory allergens (gluten cereals, crustaceans, milk, eggs, fish, peanuts, tree nuts, soy, or sulphites ≥10 mg/kg) are exempt from carrying a separate allergen warning declaration under Regulation 5(14).', 'Food Safety and Standards (Labelling and Display) Regulations, 2020', 'Regulation 5(14) – Declaration Regarding Food Allergen', '2022-07-01', true)
on conflict (id) do update set
  rule_id = excluded.rule_id, condition = excluded.condition, description = excluded.description, source_document = excluded.source_document, source_section = excluded.source_section, effective_from = excluded.effective_from;
