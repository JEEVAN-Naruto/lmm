import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  BookOpen,
  Check,
  CheckCircle2,
  ExternalLink,
  FileCheck2,
  FlaskConical,
  Gavel,
  Landmark,
  Package,
  RefreshCw,
  ScanSearch,
  ShieldCheck,
  Thermometer,
} from 'lucide-react';
import { FSSAI_LEGAL_RULES } from '../../supabase/seedData';

type SectionKey =
  | 'checklist'
  | 'mandate'
  | 'formulation'
  | 'licensing'
  | 'labelling'
  | 'operations'
  | 'penalties'
  | 'references';

type FormulationType = 'standardized' | 'proprietary' | 'novel' | 'supplement';
type BusinessActivity =
  | 'manufacturer'
  | 'petty_fbo'
  | 'caterer'
  | 'importer'
  | 'ecommerce'
  | 'five_star_airport';
type TurnoverBand = 'upto_1_5cr' | '1_5cr_to_50cr' | 'above_50cr';
type SalesChannel = 'retail' | 'ecommerce' | 'both';
type StorageCondition = 'ambient' | 'chilled' | 'frozen';

interface ChecklistItem {
  id: string;
  title: string;
  detail: string;
  tag?: string;
}

const sections: Array<{ key: SectionKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'checklist', label: 'Interactive Checklist', icon: FileCheck2 },
  { key: 'mandate', label: 'Mandate', icon: Landmark },
  { key: 'formulation', label: 'Ingredients', icon: FlaskConical },
  { key: 'licensing', label: 'Licensing', icon: BadgeCheck },
  { key: 'labelling', label: 'Labelling', icon: Package },
  { key: 'operations', label: 'Schedule 4', icon: Thermometer },
  { key: 'penalties', label: 'Penalties', icon: Gavel },
  { key: 'references', label: 'References', icon: BookOpen },
];

const Card: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs">
    <h3 className="mb-2 text-sm font-bold text-[#004a99]">{title}</h3>
    <div className="space-y-2 text-sm leading-relaxed text-slate-700">{children}</div>
  </div>
);

const Table: React.FC<{ headers: string[]; rows: React.ReactNode[][] }> = ({ headers, rows }) => (
  <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
    <table className="w-full text-left text-sm">
      <thead className="bg-[#004a99] text-white">
        <tr>
          {headers.map((h) => (
            <th key={h} className="px-3 py-2 text-xs font-semibold uppercase tracking-wide">{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <tr key={i} className="border-t border-slate-100 odd:bg-white even:bg-slate-50">
            {row.map((cell, j) => (
              <td key={j} className="px-3 py-2 align-top text-slate-700">{cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

const Bullets: React.FC<{ items: React.ReactNode[] }> = ({ items }) => (
  <ul className="list-disc space-y-1 pl-5">
    {items.map((it, i) => <li key={i}>{it}</li>)}
  </ul>
);

const CheckableList: React.FC<{
  items: ChecklistItem[];
  checkedMap: Record<string, boolean>;
  onToggle: (id: string) => void;
}> = ({ items, checkedMap, onToggle }) => (
  <div className="divide-y divide-slate-100 rounded border border-slate-200 bg-slate-50/50">
    {items.map((item) => {
      const checked = Boolean(checkedMap[item.id]);
      return (
        <button
          key={item.id}
          type="button"
          onClick={() => onToggle(item.id)}
          className={`flex w-full cursor-pointer items-start gap-3 p-3 text-left transition-colors select-none ${
            checked ? 'bg-emerald-50/50' : 'bg-white hover:bg-slate-50'
          }`}
        >
          <span
            className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
              checked
                ? 'border-emerald-600 bg-emerald-600 text-white'
                : 'border-slate-300 bg-white'
            }`}
          >
            {checked && <Check className="h-3 w-3 stroke-[3]" />}
          </span>
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`text-xs font-bold ${
                  checked ? 'line-through text-slate-500' : 'text-slate-900'
                }`}
              >
                {item.title}
              </span>
              {item.tag && (
                <span className="rounded bg-blue-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#004a99] border border-blue-200">
                  {item.tag}
                </span>
              )}
            </div>
            <p className="text-xs leading-relaxed text-slate-600">{item.detail}</p>
          </div>
        </button>
      );
    })}
  </div>
);

export const FssaiGuidePage: React.FC = () => {
  const [active, setActive] = useState<SectionKey>('checklist');

  // Interactive Product & Licensing Checklist Wizard State
  const [productName, setProductName] = useState<string>('');
  const [formulation, setFormulation] = useState<FormulationType>('standardized');
  const [activity, setActivity] = useState<BusinessActivity>('manufacturer');
  const [turnover, setTurnover] = useState<TurnoverBand>('upto_1_5cr');
  const [salesChannel, setSalesChannel] = useState<SalesChannel>('retail');
  const [storage, setStorage] = useState<StorageCondition>('ambient');

  // Allergens / Special Attributes
  const [hasAllergens, setHasAllergens] = useState<boolean>(false);
  const [isNonVeg, setIsNonVeg] = useState<boolean>(false);
  const [isFortified, setIsFortified] = useState<boolean>(false);
  const [isImportedOrigin, setIsImportedOrigin] = useState<boolean>(false);

  // Interactive Checkboxes Completion State
  const [checkedItems, setCheckedItems] = useState<Record<string, boolean>>({});

  const toggleCheckItem = (id: string) => {
    setCheckedItems((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const resetWizard = () => {
    setProductName('');
    setFormulation('standardized');
    setActivity('manufacturer');
    setTurnover('upto_1_5cr');
    setSalesChannel('retail');
    setStorage('ambient');
    setHasAllergens(false);
    setIsNonVeg(false);
    setIsFortified(false);
    setIsImportedOrigin(false);
    setCheckedItems({});
  };

  // 1. Dynamically compute Required FSSAI Licence Tier, Form & Annual Fee (1 April 2026 rules + statutory overrides)
  const licenceDetermination = useMemo(() => {
    const centralReasons: string[] = [];

    if (activity === 'importer') {
      centralReasons.push('Importer of food articles / ingredients (mandatory Central Licence)');
    }
    if (activity === 'ecommerce') {
      centralReasons.push('E-Commerce food platform operator (mandatory Central Licence)');
    }
    if (activity === 'five_star_airport') {
      centralReasons.push('5-Star Hotel / Airport / Seaport / Railway food premises (Central jurisdiction)');
    }
    if (formulation === 'supplement') {
      centralReasons.push('Health Supplement / Nutraceutical formulation (Central-only product category)');
    }
    if (formulation === 'proprietary') {
      centralReasons.push('Proprietary Food manufacturing (Central Licence category)');
    }
    if (formulation === 'novel') {
      centralReasons.push('Non-Specified / Novel Food manufacturing (Central Licence + prior HQ approval)');
    }
    if (turnover === 'above_50cr') {
      centralReasons.push('Annual turnover above ₹50 Crore (1 April 2026 Central threshold)');
    }

    if (centralReasons.length > 0) {
      return {
        tier: 'Central Licence' as const,
        badgeColor: 'bg-purple-50 text-purple-900 border-purple-300',
        form: 'Form B (Central — FoSCoS)',
        fee: '₹7,500 / year',
        isOverride: turnover !== 'above_50cr',
        rationale: centralReasons.join(' • '),
        caveat:
          'Perpetually valid under 2026 amendments subject to timely annual fee filing and compliance per premises.',
      };
    }

    if (activity === 'caterer') {
      return {
        tier: 'State Licence' as const,
        badgeColor: 'bg-blue-50 text-[#004a99] border-blue-300',
        form: 'Form B (State — FoSCoS)',
        fee: '₹2,000 – ₹5,000 / year',
        isOverride: turnover === 'upto_1_5cr',
        rationale:
          turnover === 'upto_1_5cr'
            ? 'Statutory Override: All Caterers / Food Service operators require at least a State Licence even when turnover is up to ₹1.5 Crore.'
            : 'Caterer / Food Service with annual turnover between ₹1.5 Cr and ₹50 Cr.',
        caveat:
          'Note: Catering units operating inside airports, seaports, railway stations or 5-star hotels require a Central Licence (₹7,500/yr).',
      };
    }

    if (turnover === '1_5cr_to_50cr') {
      return {
        tier: 'State Licence' as const,
        badgeColor: 'bg-blue-50 text-[#004a99] border-blue-300',
        form: 'Form B (State — FoSCoS)',
        fee: '₹2,000 – ₹5,000 / year',
        isOverride: false,
        rationale:
          'Annual turnover above ₹1.5 Crore up to ₹50 Crore under the 1 April 2026 FoSCoS licensing thresholds.',
        caveat:
          'Exact State Licence slab (₹2,000, ₹3,000 or ₹5,000/yr) depends on installed daily production capacity (MT / kL per day).',
      };
    }

    // Turnover is Up to ₹1.5 Crore and no Central/Caterer statutory override
    if (activity === 'petty_fbo') {
      return {
        tier: 'Basic Registration' as const,
        badgeColor: 'bg-emerald-50 text-emerald-900 border-emerald-300',
        form: 'Form A (Basic Registration — FoSCoS)',
        fee: '₹100 / year',
        isOverride: false,
        rationale:
          'Petty FBO / Home Baker / Small Retailer with annual turnover up to ₹1.5 Crore (effective 1 April 2026) and standardized food scope.',
        caveat:
          'Petty production capacity must not exceed 100 kg / 100 L per day (or milk up to 500 L/day); exceeding capacity triggers State Licence.',
      };
    }

    // Manufacturer / Processor with Standardized Food & Turnover <= ₹1.5 Cr
    return {
      tier: 'Basic Registration' as const,
      badgeColor: 'bg-emerald-50 text-emerald-900 border-emerald-300',
      form: 'Form A (₹100/yr) — or State Form B if non-petty capacity',
      fee: '₹100 / year (State Form B: ₹3,000–₹5,000/yr if > 100 kg/L/day)',
      isOverride: false,
      rationale:
        'Standardized food processor with turnover up to ₹1.5 Crore (1 April 2026 threshold) qualifies for Basic Registration (Form A) if operating within petty output limits (≤ 100 kg/L/day).',
      caveat:
        'If production exceeds 100 kg/L per day, or involves dairy (>500 L/day), meat, slaughtering or vegetable oil processing, obtain State Licence (Form B, ₹2,000–₹5,000/yr).',
    };
  }, [activity, formulation, turnover]);

  // Card 1 Checkable Licensing Action Items
  const licensingChecklist = useMemo<ChecklistItem[]>(() => {
    const items: ChecklistItem[] = [
      {
        id: 'lic-foscos-filing',
        title: `Obtain ${licenceDetermination.tier} (${licenceDetermination.form.split(' ')[0]} ${licenceDetermination.form.split(' ')[1]}) on FoSCoS`,
        detail: `Register each distinct manufacturing, storage or retail premises on foscos.fssai.gov.in (${licenceDetermination.fee}).`,
        tag: licenceDetermination.tier,
      },
      {
        id: 'lic-display-cert',
        title: 'Prominent Display of 14-Digit FSSAI Certificate & Food Safety Display Board',
        detail:
          'Display the valid 14-digit FSSAI Licence / Registration certificate and colour-coded Food Safety Display Board (FSDB) at a prominent place in the premises.',
        tag: 'Reg. 2.1',
      },
      {
        id: 'lic-fostac',
        title: 'Trained FoSTaC Food Safety Supervisor (FSS)',
        detail:
          'Maintain at least one certified Food Safety Supervisor trained under FoSTaC (Basic / Manufacturing / Catering / Advance course matching business activity) per 25 food handlers.',
        tag: 'FoSTaC',
      },
      {
        id: 'lic-perpetual-fee',
        title: 'Annual Fee Maintenance for Perpetual Validity (2026 Regime)',
        detail:
          'Ensure annual FoSCoS compliance fee is remitted on schedule so perpetual registration/licence validity remains active without late-fee accrual.',
        tag: '2026 Rule',
      },
    ];

    if (activity === 'importer' || isImportedOrigin) {
      items.push({
        id: 'lic-iec-fics',
        title: 'DGFT IEC Linkage & FSSAI Import Clearance System (FICS) Registration',
        detail:
          'Link Importer-Exporter Code (IEC) with Central FSSAI Licence and obtain FICS Non-Objection Certificate (NOC) for imported consignments.',
        tag: 'Import Regs 2017',
      });
    }

    return items;
  }, [licenceDetermination, activity, isImportedOrigin]);

  // 2. Formulation & Prior-Approval Requirements
  const formulationChecklist = useMemo<ChecklistItem[]>(() => {
    const items: ChecklistItem[] = [];

    if (formulation === 'novel') {
      items.push({
        id: 'form-novel-approval',
        title: 'Mandatory Prior Central Approval (2017 Non-Specified Food Regulations)',
        detail:
          'Submit Form-I technical dossier (composition, safety/toxicology studies, international regulatory status, analytical method) and secure formal FSSAI HQ approval BEFORE manufacture, import or sale.',
        tag: 'PRIOR APPROVAL',
      });
    } else if (formulation === 'supplement') {
      items.push(
        {
          id: 'form-supp-rda',
          title: 'ICMR ≤ 1 RDA Nutrient Ceiling Verification',
          detail:
            'Verify vitamins, minerals and amino acids do not exceed 100% of one Recommended Dietary Allowance (1 RDA) prescribed by ICMR for the target demographic.',
          tag: 'Nutra Regs 2022',
        },
        {
          id: 'form-supp-botanical',
          title: 'Permitted Botanical Schedule & Plant-Part Verification',
          detail:
            'Confirm every botanical/extract and exact plant part used (e.g. Ashwagandha root only — leaves prohibited) appears in permitted schedules within prescribed daily intake ranges.',
          tag: 'Botanical Check',
        }
      );
    } else if (formulation === 'proprietary') {
      items.push(
        {
          id: 'form-prop-ingredients',
          title: 'Approved Ingredients & Category-Specific Food Additives Only',
          detail:
            'Confirm all base ingredients are standardized/permitted foods and food additives (INS colours, preservatives, emulsifiers, sweeteners) fall strictly within functional class limits for the closest food category.',
          tag: 'Reg. 2.12',
        },
        {
          id: 'form-prop-claims',
          title: 'Zero Unapproved Health or Disease-Risk-Reduction Claims',
          detail:
            'Ensure Proprietary Food makes no medicinal, therapeutic or unapproved health claims unless specifically substantiated and cleared under Claims Regulations, 2018.',
          tag: 'Claims Regs 2018',
        }
      );
    } else {
      items.push({
        id: 'form-std-identity',
        title: 'Vertical Compositional & Purity Standards Compliance',
        detail:
          'Verify moisture, fat %, protein %, acidity, total ash, TSS and microbiological parameters strictly meet FSS (Food Products Standards & Food Additives) Regulations, 2011 for this commodity.',
        tag: 'FPSFA 2011',
      });
    }

    items.push(
      {
        id: 'form-additives-contaminants',
        title: 'Additive Limits (ppm / GMP) & Contaminant Tolerance Check',
        detail:
          'Verify preservatives, synthetic colours and sweeteners are within numerical ppm ceilings, and heavy metals (Pb, As, Hg), mycotoxins (aflatoxin) & pesticide residues meet FSS Contaminants Regulations, 2011.',
        tag: 'Safety Limits',
      },
      {
        id: 'form-coa-suppliers',
        title: 'Supplier FSSAI Licence & Certificate of Analysis (CoA) Verification',
        detail:
          'Procure raw materials exclusively from FSSAI-licensed/registered vendors; inspect batch-wise CoA and shelf-life remaining upon inward receipt.',
        tag: 'CoA Audit',
      }
    );

    if (isFortified) {
      items.push({
        id: 'form-fortified-dosage',
        title: 'Statutory Fortificant Premix Range Verification (+F)',
        detail:
          'Verify added micronutrients match exact min–max mg/kg or IU levels under FSS (Fortification of Foods) Regulations, 2018 using FSSAI-approved premix suppliers.',
        tag: '+F Regs 2018',
      });
    }

    return items;
  }, [formulation, isFortified]);

  // 3. Tailored Mandatory Label Checklist
  const labelChecklist = useMemo<ChecklistItem[]>(() => {
    const isOnline = salesChannel === 'ecommerce' || salesChannel === 'both' || activity === 'ecommerce';
    const needsImportLabel = isImportedOrigin || activity === 'importer';

    const items: ChecklistItem[] = [
      {
        id: 'lbl-fssai-logo',
        title: '14-Digit FSSAI Licence / Registration Number + Official FSSAI Logo',
        detail:
          'Display official FSSAI logo with the 14-digit licence/registration number of the brand owner / marketer in contrasting colour and statutory minimum font height.',
        tag: 'FSSAI-LICENSE',
      },
      {
        id: 'lbl-veg-nonveg',
        title: isNonVeg
          ? 'Non-Vegetarian Symbol (Brown Filled Triangle inside Brown Square)'
          : 'Vegetarian Symbol (Green Filled Circle inside Green Square)',
        detail: isNonVeg
          ? 'Product contains non-vegetarian / egg ingredients — prominently display the statutory brown filled triangle inside a brown-outlined square near the product name on PDP.'
          : 'Confirm zero animal/egg derivatives and prominently display the statutory green filled circle inside a green-outlined square near the product name on PDP.',
        tag: 'FSSAI-VEG-SYMBOL',
      },
      {
        id: 'lbl-ingredients',
        title: 'Descending Order Ingredient List & INS Additive Declarations',
        detail:
          'Declare true food name on PDP and complete list of ingredients in descending order of weight/volume at manufacture, with functional class titles and INS numbers for additives.',
        tag: 'FSSAI-INGREDIENTS',
      },
      {
        id: 'lbl-nutrition',
        title: 'Nutritional Information per 100 g / 100 ml AND per Serve (% RDA)',
        detail:
          'Declare Energy (kcal), Protein, Carbohydrate, Total Sugars, Added Sugars, Total Fat, Saturated Fat, Trans Fat and Sodium per 100 g/ml plus per-serve % contribution to RDA.',
        tag: 'FSSAI-NUTRITION',
      },
      {
        id: 'lbl-dates-batch-mrp',
        title: 'Batch/Lot No., Mfg/Pack Date, Expiry / Use By Date, Net Qty & MRP',
        detail:
          'Declare traceable Batch/Lot code, Date of Manufacture, explicit Expiry / Use By date (unencrypted DD/MM/YY or MMM YYYY per shelf life), SI Net Quantity, MRP (incl. of all taxes) & Consumer Care.',
        tag: 'PCR + FSSAI',
      },
      {
        id: 'lbl-packaging-storage',
        title: `Food-Grade Packaging (2018 Regs) & Storage Declaration (${
          storage === 'frozen'
            ? 'Frozen ≤ −18 °C'
            : storage === 'chilled'
            ? 'Chilled ≤ 4 °C'
            : 'Cool, Dry Ambient'
        })`,
        detail:
          storage === 'frozen'
            ? 'Use food-grade freeze-safe packaging (IS standards) and print bold storage condition: "KEEP FROZEN AT −18 °C OR BELOW — DO NOT REFREEZE ONCE THAWED".'
            : storage === 'chilled'
            ? 'Use food-grade barrier packaging and print bold cold-chain storage condition: "KEEP REFRIGERATED AT 4 °C OR BELOW".'
            : 'Use virgin food-grade migration-compliant packaging (FSS Packaging Regs, 2018) and declare ambient storage instructions ("Store in a cool, dry & hygienic place").',
        tag: 'Packaging 2018',
      },
    ];

    if (hasAllergens) {
      items.push({
        id: 'lbl-allergen-box',
        title: 'Mandatory Statutory Allergen Warning Box ("CONTAINS ...")',
        detail:
          'Clearly declare statutory allergens immediately below the ingredient list (gluten cereals, crustaceans, milk, eggs, fish, peanuts, tree nuts, soybeans, sulphites ≥ 10 mg/kg) + cross-contact "MAY CONTAIN" advisory if applicable.',
        tag: 'FSSAI-ALLERGEN',
      });
    }

    if (isFortified) {
      items.push({
        id: 'lbl-fortified-logo',
        title: 'Official "+F" Food Fortification Logo & Fortificant Claim',
        detail:
          'Display the statutory blue "+F" square logo ("Fortified with ..." & "Sampoorna Poshan Swasth Jeevan" where permitted); avoid "+F" if product falls under HFSS exclusion criteria.',
        tag: '+F Logo',
      });
    }

    if (needsImportLabel) {
      items.push({
        id: 'lbl-import-origin',
        title: 'Country of Origin + Importer Name, Indian Address & FSSAI No.',
        detail:
          'Declare Country of Origin alongside complete Indian Importer name, registered postal address, and Importer 14-digit Central FSSAI Licence number (rectifiable sticker rules apply only where permitted at port).',
        tag: 'Imported Origin',
      });
    }

    if (isOnline) {
      items.push({
        id: 'lbl-ecommerce-shelflife',
        title: 'E-Commerce ≥ 30% Shelf-Life (or 45 Days) & Listing PDP Disclosure',
        detail:
          'Ensure online deliveries retain at least 30% of total shelf life or 45 days before expiry at time of delivery to consumer, and display mandatory label declarations & Seller FSSAI number on the digital product page.',
        tag: 'E-Comm Regs',
      });
    }

    if (formulation === 'supplement') {
      items.push({
        id: 'lbl-supplement-advisory',
        title: 'Supplement Mandatory Label Advisories ("NOT FOR MEDICINAL USE")',
        detail:
          'Print category header ("HEALTH SUPPLEMENT" / "NUTRACEUTICAL"), "NOT FOR MEDICINAL USE", recommended daily usage, "Not to exceed the stated recommended daily usage", and "Keep out of reach of children".',
        tag: 'Nutra Label',
      });
    }

    return items;
  }, [salesChannel, activity, isImportedOrigin, isNonVeg, storage, hasAllergens, isFortified, formulation]);

  // 4. Schedule 4 Operations & Filing Checklist
  const operationsChecklist = useMemo<ChecklistItem[]>(() => {
    const requiresAnnualReturn =
      licenceDetermination.tier !== 'Basic Registration' &&
      (activity === 'manufacturer' ||
        activity === 'importer' ||
        formulation === 'proprietary' ||
        formulation === 'novel' ||
        formulation === 'supplement');

    const items: ChecklistItem[] = [
      {
        id: 'ops-unidirectional',
        title: 'Unidirectional Plant / Kitchen Flow & Pest-Control Logs',
        detail:
          'Maintain strict forward-only movement (raw receiving → preparation/processing → packaging → dispatch) with washable floors/walls, air curtains/fly screens, and documented pest-control schedules.',
        tag: 'Schedule 4',
      },
      {
        id: 'ops-water-nabl',
        title: 'Semi-Annual Potable Water Testing (NABL-Accredited Lab)',
        detail:
          'Test water used as an ingredient or on food-contact surfaces every 6 months (chemical & bacteriological per IS 10500) at an NABL-accredited & FSSAI-notified laboratory.',
        tag: 'Every 6 Months',
      },
      {
        id: 'ops-ss304',
        title: 'Food-Grade Non-Corrosive Contact Surfaces (SS-304)',
        detail:
          'Ensure all food-contact vessels, conveyors, fillers and tables use corrosion-resistant food-grade material (SS-304 stainless steel); ban chipped enamel, lead/cadmium alloys and non-food-grade plastics.',
        tag: 'SS-304',
      },
      {
        id: 'ops-temperature',
        title:
          storage === 'frozen'
            ? 'Frozen Cold-Chain Monitoring & Calibrated Digital Logs (≤ −18 °C)'
            : storage === 'chilled'
            ? 'Chilled Cold-Chain Monitoring & Calibrated Digital Logs (≤ 4 °C)'
            : 'Ambient Dry-Store Temperature, Ventilation & FIFO/FEFO Logs',
        detail:
          storage === 'frozen'
            ? 'Maintain blast/deep freezers and reefer vehicles continuously at ≤ −18 °C with calibrated digital data loggers, alarm thresholds and shift-wise temperature logbooks.'
            : storage === 'chilled'
            ? 'Maintain cold rooms, chillers and last-mile insulated dispatch continuously at ≤ 4 °C with calibrated digital thermometers and twice-daily temperature logs.'
            : 'Store pallets off the floor and away from walls in clean, dry, ventilated rooms; maintain temperature/humidity checks and strict FEFO (First-Expiry-First-Out) stock rotation.',
        tag: storage === 'frozen' ? '≤ −18 °C' : storage === 'chilled' ? '≤ 4 °C' : 'Ambient FEFO',
      },
      {
        id: 'ops-medical-hygiene',
        title: 'Annual Food Handler Medical Fitness Certificates & Personal Hygiene',
        detail:
          'Retain signed annual medical fitness certificates (Performa under Schedule 4) & enteric vaccination records for every handler; enforce hairnets, aprons, handwashing stations and illness reporting.',
        tag: 'Medical Fitness',
      },
      {
        id: 'ops-traceability',
        title: 'Batch Traceability, FSMS Plan & Mock Recall Register',
        detail:
          'Maintain one-step-back / one-step-forward batch records, finished-product NABL lab test reports (semi-annual), consumer complaint log, and documented FSSAI Food Recall procedure.',
        tag: 'Traceability',
      },
      requiresAnnualReturn
        ? {
            id: 'ops-form-d1',
            title: 'Mandatory Form D-1 Annual Return on FoSCoS by 31 May',
            detail:
              'Licensed Manufacturers / Processors and Importers must file Form D-1 online via FoSCoS on or before 31 May following each financial year (₹100/day penalty up to 5× annual licence fee for late filing).',
            tag: 'Form D-1 • 31 May',
          }
        : {
            id: 'ops-records-basic',
            title: 'Purchase, Sales & Hygiene Inspection Register (Form D-1 Exempt)',
            detail:
              'Form D-1 Annual Return applies to licensed manufacturers and importers; maintain daily raw-material purchase bills, cleaning schedules and pest-control logs for FSO inspection.',
            tag: 'Records Log',
          },
    ];

    return items;
  }, [licenceDetermination.tier, activity, formulation, storage]);

  const allChecklistIds = useMemo(
    () => [
      ...licensingChecklist.map((i) => i.id),
      ...formulationChecklist.map((i) => i.id),
      ...labelChecklist.map((i) => i.id),
      ...operationsChecklist.map((i) => i.id),
    ],
    [licensingChecklist, formulationChecklist, labelChecklist, operationsChecklist]
  );

  const completedCount = allChecklistIds.filter((id) => checkedItems[id]).length;
  const completionPct =
    allChecklistIds.length > 0 ? Math.round((completedCount / allChecklistIds.length) * 100) : 0;

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-[#004a99]/20 bg-[#e8f0fe] p-4">
        <div className="flex items-start gap-3">
          <ScanSearch className="mt-0.5 h-5 w-5 shrink-0 text-[#004a99]" />
          <div className="text-sm text-slate-700">
            <p className="font-semibold text-[#004a99]">FSSAI Food Safety Reference & Interactive Compliance Wizard — Food Safety and Standards Act, 2006</p>
            <p className="mt-1">
              Commodities classified as <b>FOOD</b> or <b>BEVERAGES</b> are automatically checked against{' '}
              <b>{FSSAI_LEGAL_RULES.length} FSSAI label rules</b> during inspection. Use the{' '}
              <b>Interactive Checklist</b> below to compute exact licensing tiers (1 April 2026 thresholds), formulation approvals, tailored label mandates and Schedule 4 operational filings for any food product.
            </p>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
        {sections.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            type="button"
            onClick={() => setActive(key)}
            className={`flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-semibold transition-colors ${
              active === key ? 'bg-white text-[#004a99] shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
      </div>

      {active === 'checklist' && (
        <div className="space-y-4">
          {/* Product & Business Configuration Wizard Card */}
          <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-[#004a99]">
                  Product &amp; Licensing Checklist Configurator
                </h3>
                <p className="text-xs text-slate-500">
                  Configure product formulation, FBO activity, turnover and attributes to generate a tailored statutory checklist.
                </p>
              </div>
              <button
                type="button"
                onClick={resetWizard}
                className="inline-flex items-center gap-1.5 self-start rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className="h-3.5 w-3.5 text-slate-500" />
                Reset Wizard
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {/* Product Name */}
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  Product Name (Optional)
                </label>
                <input
                  type="text"
                  value={productName}
                  onChange={(e) => setProductName(e.target.value)}
                  placeholder="e.g. Roasted Almond Oats Cookies"
                  className="w-full rounded border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#004a99] focus:bg-white focus:outline-hidden focus:ring-1 focus:ring-[#004a99]"
                />
              </div>

              {/* Product Formulation Type */}
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  Product Formulation Type
                </label>
                <select
                  value={formulation}
                  onChange={(e) => setFormulation(e.target.value as FormulationType)}
                  className="w-full rounded border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-900 focus:border-[#004a99] focus:bg-white focus:outline-hidden focus:ring-1 focus:ring-[#004a99]"
                >
                  <option value="standardized">Standardized Food</option>
                  <option value="proprietary">Proprietary Food</option>
                  <option value="novel">Non-Specified / Novel Food</option>
                  <option value="supplement">Health Supplement / Nutraceutical</option>
                </select>
              </div>

              {/* Business Activity */}
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  Business Activity
                </label>
                <select
                  value={activity}
                  onChange={(e) => setActivity(e.target.value as BusinessActivity)}
                  className="w-full rounded border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-900 focus:border-[#004a99] focus:bg-white focus:outline-hidden focus:ring-1 focus:ring-[#004a99]"
                >
                  <option value="manufacturer">Manufacturer / Processor</option>
                  <option value="petty_fbo">Petty FBO / Home Baker / Small Retailer</option>
                  <option value="caterer">Caterer / Food Service</option>
                  <option value="importer">Importer</option>
                  <option value="ecommerce">E-Commerce Platform</option>
                  <option value="five_star_airport">5-Star Hotel / Airport / Railway Unit</option>
                </select>
              </div>

              {/* Annual Turnover */}
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  Annual Turnover (1 Apr 2026 Slabs)
                </label>
                <select
                  value={turnover}
                  onChange={(e) => setTurnover(e.target.value as TurnoverBand)}
                  className="w-full rounded border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-900 focus:border-[#004a99] focus:bg-white focus:outline-hidden focus:ring-1 focus:ring-[#004a99]"
                >
                  <option value="upto_1_5cr">Up to ₹1.5 Crore</option>
                  <option value="1_5cr_to_50cr">Above ₹1.5 Cr to ₹50 Cr</option>
                  <option value="above_50cr">Above ₹50 Crore</option>
                </select>
              </div>

              {/* Sales Channel */}
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  Sales Channel
                </label>
                <select
                  value={salesChannel}
                  onChange={(e) => setSalesChannel(e.target.value as SalesChannel)}
                  className="w-full rounded border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-900 focus:border-[#004a99] focus:bg-white focus:outline-hidden focus:ring-1 focus:ring-[#004a99]"
                >
                  <option value="retail">Retail Store</option>
                  <option value="ecommerce">E-Commerce / Online Delivery</option>
                  <option value="both">Both</option>
                </select>
              </div>

              {/* Storage Condition */}
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  Storage Condition
                </label>
                <select
                  value={storage}
                  onChange={(e) => setStorage(e.target.value as StorageCondition)}
                  className="w-full rounded border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-900 focus:border-[#004a99] focus:bg-white focus:outline-hidden focus:ring-1 focus:ring-[#004a99]"
                >
                  <option value="ambient">Ambient</option>
                  <option value="chilled">Chilled (≤ 4 °C)</option>
                  <option value="frozen">Frozen (≤ −18 °C)</option>
                </select>
              </div>
            </div>

            {/* Allergens / Special Attributes Checkboxes */}
            <div className="pt-1">
              <span className="mb-2 block text-[11px] font-bold uppercase tracking-wider text-slate-600">
                Allergens &amp; Special Product Attributes
              </span>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  {
                    id: 'attr-allergen',
                    label: 'Contains Statutory Allergens',
                    checked: hasAllergens,
                    setChecked: setHasAllergens,
                  },
                  {
                    id: 'attr-nonveg',
                    label: 'Non-Vegetarian / Egg',
                    checked: isNonVeg,
                    setChecked: setIsNonVeg,
                  },
                  {
                    id: 'attr-fortified',
                    label: 'Fortified Food (+F)',
                    checked: isFortified,
                    setChecked: setIsFortified,
                  },
                  {
                    id: 'attr-imported',
                    label: 'Imported Ingredients / Origin',
                    checked: isImportedOrigin,
                    setChecked: setIsImportedOrigin,
                  },
                ].map((attr) => (
                  <label
                    key={attr.id}
                    className={`flex cursor-pointer items-center gap-2 rounded border px-3 py-2 text-xs font-semibold transition-colors select-none ${
                      attr.checked
                        ? 'border-[#004a99] bg-blue-50/70 text-[#004a99]'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={attr.checked}
                      onChange={(e) => attr.setChecked(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-[#004a99] focus:ring-[#004a99]"
                    />
                    <span>{attr.label}</span>
                  </label>
                ))}
              </div>
            </div>

            {/* Overall Checklist Verification Progress Bar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded border border-slate-200 bg-slate-50 px-3 py-2.5">
              <div className="flex items-center gap-2 text-xs">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                <span className="font-bold text-slate-800">
                  {productName.trim() ? `Checklist for "${productName.trim()}"` : 'Checklist Verification Progress'}:
                </span>
                <span className="font-mono font-bold text-[#004a99]">
                  {completedCount} / {allChecklistIds.length} items verified ({completionPct}%)
                </span>
              </div>
              <div className="h-2 w-full sm:w-48 overflow-hidden rounded-full border border-slate-200 bg-white">
                <div
                  className="h-full bg-emerald-600 transition-all duration-200"
                  style={{ width: `${completionPct}%` }}
                />
              </div>
            </div>
          </div>

          {/* OUTPUT CARD 1: Required FSSAI Licence Tier, Form & Annual Fee */}
          <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BadgeCheck className="h-4 w-4 text-[#004a99]" />
                <h3 className="text-sm font-bold text-[#004a99]">
                  1. Required FSSAI Licence Tier, Form &amp; Annual Fee
                </h3>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {licenceDetermination.isOverride && (
                  <span className="rounded bg-amber-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-800 border border-amber-300">
                    Statutory Category Override Applied
                  </span>
                )}
                <span
                  className={`rounded border px-2.5 py-0.5 text-xs font-bold uppercase tracking-wide ${licenceDetermination.badgeColor}`}
                >
                  {licenceDetermination.tier}
                </span>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded border border-slate-200 bg-slate-50 p-3">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Required Tier
                </span>
                <span className="mt-0.5 block text-sm font-bold text-slate-900">
                  {licenceDetermination.tier}
                </span>
              </div>
              <div className="rounded border border-slate-200 bg-slate-50 p-3">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Statutory Form
                </span>
                <span className="mt-0.5 block text-sm font-bold text-slate-900">
                  {licenceDetermination.form}
                </span>
              </div>
              <div className="rounded border border-slate-200 bg-slate-50 p-3">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Prescribed Annual Fee
                </span>
                <span className="mt-0.5 block font-mono text-sm font-bold text-[#004a99]">
                  {licenceDetermination.fee}
                </span>
              </div>
            </div>

            <div className="rounded border border-blue-200 bg-blue-50/60 p-3 text-xs text-slate-700 space-y-1">
              <p>
                <strong className="text-slate-900">Determination Basis:</strong>{' '}
                {licenceDetermination.rationale}
              </p>
              <p className="text-slate-600">{licenceDetermination.caveat}</p>
            </div>

            <CheckableList
              items={licensingChecklist}
              checkedMap={checkedItems}
              onToggle={toggleCheckItem}
            />
          </div>

          {/* OUTPUT CARD 2: Formulation & Prior-Approval Requirements */}
          <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FlaskConical className="h-4 w-4 text-[#004a99]" />
                <h3 className="text-sm font-bold text-[#004a99]">
                  2. Formulation &amp; Prior-Approval Requirements
                </h3>
              </div>
              <span className="font-mono text-[11px] text-slate-500">
                {formulationChecklist.filter((i) => checkedItems[i.id]).length}/{formulationChecklist.length} checked
              </span>
            </div>

            {formulation === 'novel' && (
              <div className="flex items-start gap-2 rounded border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <div>
                  <strong>STOP — Prior FSSAI HQ Approval Mandatory:</strong> Non-specified / novel foods, novel ingredients, new enzymes or isolated microorganisms cannot be manufactured, imported or placed on the market until formal approval is granted under the 2017 Non-Specified Food Regulations.
                </div>
              </div>
            )}

            <CheckableList
              items={formulationChecklist}
              checkedMap={checkedItems}
              onToggle={toggleCheckItem}
            />
          </div>

          {/* OUTPUT CARD 3: Tailored Mandatory Label Checklist */}
          <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Package className="h-4 w-4 text-[#004a99]" />
                <h3 className="text-sm font-bold text-[#004a99]">
                  3. Tailored Mandatory Label Checklist (FSS Labelling &amp; Display Regs, 2020)
                </h3>
              </div>
              <span className="font-mono text-[11px] text-slate-500">
                {labelChecklist.filter((i) => checkedItems[i.id]).length}/{labelChecklist.length} checked
              </span>
            </div>

            <CheckableList
              items={labelChecklist}
              checkedMap={checkedItems}
              onToggle={toggleCheckItem}
            />
          </div>

          {/* OUTPUT CARD 4: Schedule 4 Operations & Filing Checklist */}
          <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#004a99]" />
                <h3 className="text-sm font-bold text-[#004a99]">
                  4. Schedule 4 Operations, Cold-Chain &amp; Annual Filing Checklist
                </h3>
              </div>
              <span className="font-mono text-[11px] text-slate-500">
                {operationsChecklist.filter((i) => checkedItems[i.id]).length}/{operationsChecklist.length} checked
              </span>
            </div>

            <CheckableList
              items={operationsChecklist}
              checkedMap={checkedItems}
              onToggle={toggleCheckItem}
            />
          </div>
        </div>
      )}

      {active === 'mandate' && (
        <div className="grid gap-3 md:grid-cols-2">
          <Card title="Setting Standards">Frames scientifically backed benchmarks for food articles, additives, contaminants, pesticide residues and packaging materials.</Card>
          <Card title="Licensing & Registration">Mandates a 14-digit FSSAI number for every Food Business Operator (FBO) across the supply chain.</Card>
          <Card title="Surveillance, Inspection & Testing">Coordinates with State Food Safety Commissioners, Food Safety Officers (FSOs) and NABL-accredited laboratories to sample, test and audit food businesses.</Card>
          <Card title="Import Clearance & Recall">Regulates imported food articles and enforces mandatory market recalls when unsafe or misbranded food is detected.</Card>
          <Card title="Training & Consumer Awareness">Runs FoSTaC (Food Safety Training and Certification) and public health campaigns such as <i>Eat Right India</i> and Food Fortification (<b>+F</b> logo).</Card>
        </div>
      )}

      {active === 'formulation' && (
        <div className="space-y-3">
          <p className="text-sm text-slate-600">"Permitted" is never a property of an ingredient alone — it depends on the <b>food category</b>, <b>intended functional use</b> and <b>maximum permissible limit</b>.</p>
          <Table
            headers={['Product Type', 'Regulation', 'Requirement']}
            rows={[
              ['Standardized Foods', 'FSS (Food Products Standards & Food Additives) Regs, 2011', 'Dairy, oils, spices, beverages, bakery etc. must match prescribed compositional standards (fat %, moisture, acidity, purity).'],
              ['Proprietary Foods', 'FSS (Food Products Standards & Food Additives) Regs, 2011', 'Non-standardized foods using only already-approved ingredients and additives, without unapproved health claims.'],
              ['Non-Specified / Novel', 'FSS (Approval of Non-Specified Food & Food Ingredients) Regs, 2017', 'Prior central approval mandatory for novel foods, new additives, enzymes/processing aids, isolated microorganisms/algae.'],
              ['Health Supplements & Nutraceuticals', '2016 / 2022 Regulations', 'Listed botanical schedules only (e.g. Ashwagandha root, not leaves); must not exceed 1 RDA (ICMR).'],
            ]}
          />
          <Card title="Prohibitions & Limits">
            <Bullets
              items={[
                <><b>Food Additives:</b> preservatives, colours, emulsifiers and sweeteners only within category-specific GMP or numerical limits (ppm / mg per kg).</>,
                <><b>Contaminants & Toxins:</b> heavy metals (lead, arsenic, mercury), mycotoxins (aflatoxins), antibiotic and pesticide residues below statutory tolerance limits.</>,
                <><b>GM Foods:</b> prohibited unless specifically notified and cleared under dedicated safety regulations.</>,
                <><b>Raw Material Sourcing:</b> only from FSSAI-registered/licensed suppliers; verify Certificates of Analysis (CoA) and expiry on receipt.</>,
              ]}
            />
          </Card>
        </div>
      )}

      {active === 'licensing' && (
        <div className="space-y-3">
          <p className="text-sm text-slate-600">Every food business must register on the <b>FoSCoS</b> portal per premises. Thresholds effective <b>1 April 2026</b>:</p>
          <Table
            headers={['Tier', 'Annual Turnover', 'Form & Fee', 'Who Needs It']}
            rows={[
              [<b>Basic Registration</b>, 'Up to ₹1.5 Crore', 'Form A (₹100/yr)', 'Petty manufacturers, home bakers, small retailers, tea stalls, cloud kitchens below ₹1.5 Cr (unless licence-only category).'],
              [<b>State Licence</b>, '₹1.5 Cr – ₹50 Cr', 'Form B (₹2,000–₹5,000/yr)', 'Mid-sized manufacturers, processors, distributors, restaurants, hotels below 5-star, and all caterers regardless of turnover.'],
              [<b>Central Licence</b>, 'Above ₹50 Crore', 'Form B (₹7,500/yr)', 'Large manufacturers, all importers, e-commerce platforms, nutraceutical/proprietary food makers, 5-star hotels, airport/railway units, multi-state head offices.'],
            ]}
          />
          <p className="text-xs text-slate-500">Under the 2026 amendments, registrations and licences remain perpetually valid subject to timely annual fee payment and ongoing compliance.</p>
        </div>
      )}

      {active === 'labelling' && (
        <div className="space-y-3">
          <Card title="Packaging Material — FSS (Packaging) Regulations, 2018">
            Must be food-grade, non-toxic and free from migration of hazardous chemicals (virgin food-grade plastics, tinplate or glass). Recycled plastics are restricted unless specifically authorized.
          </Card>
          <Card title="Mandatory Label Declarations — FSS (Labelling and Display) Regulations, 2020">
            <Bullets
              items={[
                'Name of the food and complete ingredient list in descending order of weight/volume.',
                'Nutritional information (Energy, Protein, Carbohydrate, Total/Added Sugars, Total/Saturated/Trans Fat, Sodium) per 100 g/100 ml and per serve.',
                'Veg symbol (green dot in square) / Non-Veg symbol (brown triangle in square).',
                'Allergens: cereals with gluten, crustaceans, milk, eggs, fish, peanuts, tree nuts, soy, sulphites.',
                'FSSAI logo and 14-digit licence number of manufacturer / brand owner.',
                'Net quantity, batch/lot number, date of manufacture, use by / expiry date, country of origin.',
              ]}
            />
          </Card>
          <Card title="E-Commerce Rule">Food delivered via online platforms must retain at least <b>30% of shelf life or 45 days</b> before expiry at the time of delivery.</Card>
          <div>
            <h3 className="mb-2 text-sm font-bold text-slate-800">Automated checks applied by this system</h3>
            <Table
              headers={['Rule ID', 'Rule', 'Validation', 'Priority']}
              rows={FSSAI_LEGAL_RULES.map((r) => [
                <code className="text-xs">{r.rule_id}</code>,
                r.rule_name,
                r.validation_type,
                r.priority,
              ])}
            />
          </div>
        </div>
      )}

      {active === 'operations' && (
        <Table
          headers={['Area', 'Schedule 4 Requirement']}
          rows={[
            [<b>Premises & Layout</b>, 'Unidirectional workflow (raw material → processing → packaging → dispatch); smooth, washable walls/floors; pest-proof screens and regular pest-control logs.'],
            [<b>Potable Water & Equipment</b>, 'Water tested semi-annually at an NABL-accredited lab. Food-contact surfaces non-corrosive (e.g. SS-304). Lead, cadmium and non-food-grade plastics banned.'],
            [<b>Temperature Control</b>, 'Chilled ≤ 4 °C, frozen ≤ −18 °C, with calibrated digital temperature logs.'],
            [<b>Personnel Hygiene</b>, 'Annual medical fitness certificates; hairnets, gloves, clean uniforms; no smoking, spitting, jewellery or working with infectious illness.'],
            [<b>Traceability & Records</b>, 'Batch-wise inward logs, production records, lab reports, complaint/recall logs. Annual Return (Form D-1) due by 31 May every year.'],
          ]}
        />
      )}

      {active === 'penalties' && (
        <div className="space-y-3">
          <Table
            headers={['Offence (FSS Act, 2006)', 'Penalty']}
            rows={[
              ['Operating without a licence', 'Up to ₹10 lakh'],
              ['Substandard food', 'Fine up to ₹5 lakh'],
              ['Misbranded food', 'Fine up to ₹3 lakh'],
              ['Unhygienic processing conditions', 'Fine up to ₹1 lakh'],
              ['Unsafe food causing injury or death', 'Imprisonment up to life, fine up to ₹10 lakh, plus mandatory victim compensation'],
            ]}
          />
          <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            Automated findings are advisory. Final determination and any penal action rest with the designated Food Safety Officer / adjudicating authority.
          </div>
        </div>
      )}

      {active === 'references' && (
        <div className="grid gap-3 md:grid-cols-2">
          <Card title="Primary Legislation & Compendiums">
            <Bullets
              items={[
                'Food Safety and Standards Act, 2006 & FSS Rules, 2011',
                'FSS (Licensing and Registration of Food Businesses) Regulations, 2011 (+ 2026 turnover amendments)',
                'FSS (Food Products Standards and Food Additives) Regulations, 2011',
                'FSS (Labelling and Display) Regulations, 2020 & FSS (Packaging) Regulations, 2018',
                'FSS (Approval of Non-Specified Food and Food Ingredients) Regulations, 2017',
              ]}
            />
          </Card>
          <Card title="Official Portals">
            {[
              ['https://www.fssai.gov.in', 'fssai.gov.in', 'Compendiums, advisories and standards'],
              ['https://foscos.fssai.gov.in', 'foscos.fssai.gov.in', 'Licence applications, renewals, annual returns'],
              ['https://fostac.fssai.gov.in', 'fostac.fssai.gov.in', 'Food Safety Supervisor certification'],
            ].map(([href, label, desc]) => (
              <a
                key={href}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-start gap-2 rounded border border-slate-200 p-2 hover:border-[#004a99] hover:bg-slate-50"
              >
                <ExternalLink className="mt-0.5 h-4 w-4 shrink-0 text-[#004a99]" />
                <span>
                  <span className="font-semibold text-[#004a99]">{label}</span>
                  <span className="block text-xs text-slate-500">{desc}</span>
                </span>
              </a>
            ))}
          </Card>
        </div>
      )}
    </div>
  );
};
