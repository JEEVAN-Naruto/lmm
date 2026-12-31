// Deterministic SYNTHETIC labels with exact ground truth. They exercise the pipeline and guard against
// regressions; they are not a substitute for photographs of real packs (see README.md in this folder).

import sharp, { type OverlayOptions } from 'sharp';

export type Stratum = 'clean' | 'glossy_foil' | 'curved_pet' | 'tiny_sachet' | 'smudged_inkjet' | 'imported_sticker';
export const STRATA: Stratum[] = ['clean', 'glossy_foil', 'curved_pet', 'tiny_sachet', 'smudged_inkjet', 'imported_sticker'];

export interface Golden {
  id: string;
  stratum: Stratum;
  /** Expected normalized values; null means the declaration is genuinely absent from the pack. */
  fields: Record<string, string | null>;
  /** rule_ids that are truly violated on this pack. */
  violations: string[];
}

export interface LabelCase {
  golden: Golden;
  image: Buffer;
}

function rng(seed: number) {
  let s = seed * 7919 + 13;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}
const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');

const PRODUCTS = [
  { brand: 'Annapurna', name: 'Masala Oats', ing: 'Rolled Oats (Oat), Iodised Salt, Spices, Milk Solids', alg: 'Contains Oats, Milk', cat: 'FOOD' },
  { brand: 'Suryodaya', name: 'Butter Biscuits', ing: 'Wheat Flour, Sugar, Edible Vegetable Oil, Butter, Salt', alg: 'Contains Wheat, Milk', cat: 'FOOD' },
  { brand: 'Kaveri', name: 'Roasted Peanut Snack', ing: 'Peanut, Rice Flour, Edible Vegetable Oil, Salt', alg: 'Contains Peanut', cat: 'FOOD' },
  { brand: 'Nilgiri', name: 'Mango Fruit Drink', ing: 'Water, Mango Pulp, Sugar, Citric Acid', alg: null, cat: 'BEVERAGES' },
];

async function dotMatrix(text: string, dot: number, jitter: () => number, smudge: number): Promise<{ png: Buffer; w: number; h: number }> {
  const cell = 15;
  const w = Math.ceil(text.length * 9.2) + 6;
  const { data } = await sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${cell}"><rect width="100%" height="100%" fill="#fff"/><text x="2" y="12" font-family="DejaVu Sans, Arial, sans-serif" letter-spacing="1.2" font-size="13" fill="#000">${esc(text)}</text></svg>`
    )
  )
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let dots = '';
  for (let y = 0; y < cell; y++)
    for (let x = 0; x < w; x++)
      if (data[y * w + x] < 140) {
        const jx = (jitter() - 0.5) * dot * 0.15;
        const jy = (jitter() - 0.5) * dot * 0.15;
        dots += `<circle cx="${(x + 0.5) * dot + jx}" cy="${(y + 0.5) * dot + jy}" r="${dot * 0.52}"/>`;
      }
  let img = sharp(
    Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w * dot}" height="${cell * dot}"><g fill="#1c1c28">${dots}</g></svg>`)
  );
  if (smudge > 0) img = sharp(await img.png().toBuffer()).blur(smudge);
  return { png: await img.png().toBuffer(), w: w * dot, h: cell * dot };
}

export async function makeLabel(index: number, inspection = new Date(Date.UTC(2026, 11, 30))): Promise<LabelCase> {
  const stratum = STRATA[index % STRATA.length];
  const rand = rng(index + 1);
  const variant = Math.floor(index / STRATA.length);
  const product = PRODUCTS[(index + variant) % PRODUCTS.length];
  const liquid = product.cat === 'BEVERAGES';
  const violations: string[] = [];

  // Every third label in a stratum carries one deliberate, clearly printed violation.
  const defect = variant % 3 === 2 ? ['unit', 'expired', 'license', 'usp'][Math.floor(variant / 3 + index) % 4] : null;

  const qty = [200, 500, 75, 150, 400, 250][(index * 5 + variant) % 6];
  const unit = liquid ? 'ml' : 'g';
  const printedUnit = defect === 'unit' ? (liquid ? 'mltr' : 'gms') : unit;
  if (defect === 'unit') violations.push('LM-PC-R06-QTY');
  const mrp = 20 + Math.floor(rand() * 30) * 5;
  const usp = (mrp / qty).toFixed(2);
  if (defect === 'usp') violations.push('LM-PC-R06-USP');

  const mfg = new Date(Date.UTC(2026, defect === 'expired' ? 0 : 7 + Math.floor(rand() * 3), 1 + Math.floor(rand() * 27)));
  const exp = new Date(Date.UTC(defect === 'expired' ? 2026 : 2027, defect === 'expired' ? 6 : 3 + Math.floor(rand() * 6), 1 + Math.floor(rand() * 27)));
  if (exp < inspection) violations.push('FSSAI-EXPIRED-STOCK');
  const dmy = (d: Date) =>
    `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
  const license = `1${String(Math.floor(rand() * 9e12) + 1e12)}`.padEnd(14, '4').slice(0, 14);
  const printedLicense = defect === 'license' ? license.slice(0, 12) : license;
  if (defect === 'license') violations.push('FSSAI-LICENSE');
  const batch = `B${Math.floor(rand() * 9000) + 1000}K`;
  const imported = stratum === 'imported_sticker';

  const W = 1500;
  const H = 1900;
  const bg = stratum === 'glossy_foil' ? '#c9c2b4' : '#f4f0e4';
  const t = (x: number, y: number, size: number, s: string, extra = '') =>
    `<text x="${x}" y="${y}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${size}" fill="#1a1a1a" ${extra}>${esc(s)}</text>`;
  const lines = [
    t(90, 150, 84, product.brand.toUpperCase(), 'font-weight="bold"'),
    t(90, 235, 54, product.name),
    t(90, 330, 30, `Generic Name: ${product.name}`),
    t(90, 385, 34, `Net Quantity: ${qty} ${printedUnit}`, 'font-weight="bold"'),
    `<g transform="translate(1290,90)"><rect width="104" height="104" fill="#fff" stroke="#15803d" stroke-width="10"/><circle cx="52" cy="52" r="28" fill="#15803d"/></g>`,
    t(90, 480, 28, `Ingredients: ${product.ing}`),
    ...(product.alg ? [t(90, 530, 28, `Allergen Information: ${product.alg}`)] : []),
    t(90, 620, 30, 'Nutritional Information (per 100 g)', 'font-weight="bold"'),
    ...['Energy 412 kcal', 'Protein 9.5 g', 'Carbohydrate 66.2 g', 'Total Sugars 12.0 g', 'Total Fat 11.4 g', 'Sodium 310 mg'].map((s, i) =>
      t(90 + (i % 2) * 560, 672 + Math.floor(i / 2) * 46, 28, s)
    ),
    t(90, 880, 28, `Manufactured by: ${product.brand} Foods Pvt Ltd, Plot 14, MIDC Industrial Area,`),
    t(90, 922, 28, imported ? 'Colombo 00700, Sri Lanka' : 'Pune, Maharashtra 411019, India'),
    t(90, 1000, 28, `fssai Lic. No. ${printedLicense}`),
    t(90, 1060, 28, `Customer Care: 1800 233 4455, care@${product.brand.toLowerCase()}.in`),
    ...['MRP (Incl. of all taxes):', 'USP:', 'Batch No.:', 'Mfg. Date:', 'Use By Date:'].map((s, i) => t(90, 1235 + i * 105, 32, s, 'font-weight="bold"')),
  ];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%" fill="${bg}"/>${lines.join('')}</svg>`;

  const smudge = stratum === 'smudged_inkjet' ? 1.6 : 0.5;
  const stampTexts = [
    `Rs. ${mrp}.00`,
    defect === 'usp' ? `${usp}` : `Rs. ${usp} / ${unit}`,
    batch,
    dmy(mfg),
    dmy(exp),
  ];
  const overlays: OverlayOptions[] = [];
  for (let i = 0; i < stampTexts.length; i++) {
    const s = await dotMatrix(stampTexts[i], 3.6, rand, smudge);
    overlays.push({ input: s.png, left: 610, top: 1195 + i * 105 });
  }
  if (imported) {
    const st = `<svg xmlns="http://www.w3.org/2000/svg" width="1320" height="150"><rect width="100%" height="100%" fill="#fff" stroke="#999"/>${t(20, 45, 28, 'Imported by: Sagar Imports Pvt Ltd, 22 Dock Road, Chennai 600001, India')}${t(20, 100, 28, 'Country of Origin: Sri Lanka')}</svg>`;
    overlays.push({ input: await sharp(Buffer.from(st)).rotate(1.2, { background: '#00000000' }).png().toBuffer(), left: 80, top: 1705 });
  }
  let img = await sharp(Buffer.from(svg)).composite(overlays).png().toBuffer();

  if (stratum === 'glossy_foil') {
    const gx = 950 + rand() * 300;
    const gy = 250 + rand() * 500;
    const glare = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><radialGradient id="g"><stop offset="0" stop-color="#fff" stop-opacity="1"/><stop offset=".6" stop-color="#fff" stop-opacity="1"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs><ellipse cx="${gx}" cy="${gy}" rx="330" ry="150" fill="url(#g)" transform="rotate(-20 ${gx} ${gy})"/></svg>`;
    img = await sharp(img).composite([{ input: Buffer.from(glare) }]).png().toBuffer();
  }
  if (stratum === 'curved_pet') img = await cylinder(img, W, H);
  if (stratum === 'tiny_sachet') img = await sharp(img).resize({ width: 950 }).blur(0.6).png().toBuffer();
  if (stratum === 'smudged_inkjet') img = await sharp(img).linear(0.42, 4).png().toBuffer(); // dim shop light
  const image = await sharp(img).flatten({ background: '#777' }).jpeg({ quality: 88 }).toBuffer();

  return {
    image,
    golden: {
      id: `syn-${String(index).padStart(3, '0')}-${stratum}`,
      stratum,
      fields: {
        net_quantity: `${qty} ${printedUnit}`,
        mrp: mrp.toFixed(2),
        manufacturing_date: mfg.toISOString().slice(0, 10),
        use_by_date: exp.toISOString().slice(0, 10),
        batch_number: batch,
        fssai_license_number: printedLicense,
        consumer_care_contact: '1800 233 4455',
        country_of_origin: imported ? 'Sri Lanka' : null,
      },
      violations,
    },
  };
}

/** Horizontal foreshortening of a label wrapped round a bottle, with shading at the edges. */
async function cylinder(img: Buffer, w: number, h: number): Promise<Buffer> {
  const { data, info } = await sharp(img).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const out = Buffer.alloc(w * h * 3);
  const half = w / 2;
  const maxA = 0.95;
  for (let x = 0; x < w; x++) {
    const u = (x - half) / half;
    const a = Math.asin(u * Math.sin(maxA));
    const sx = Math.min(w - 1, Math.max(0, half + (a / maxA) * half));
    const shade = 0.55 + 0.45 * Math.cos(a);
    const x0 = Math.floor(sx);
    const x1 = Math.min(w - 1, x0 + 1);
    const f = sx - x0;
    for (let y = 0; y < h; y++)
      for (let c = 0; c < 3; c++) {
        const p = data[(y * info.width + x0) * 3 + c] * (1 - f) + data[(y * info.width + x1) * 3 + c] * f;
        out[(y * w + x) * 3 + c] = p * shade;
      }
  }
  return sharp(out, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
}
