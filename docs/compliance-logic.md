# Legal Metrology Compliance Logic & Statutory Evaluation Framework

## 1. Statutory Context & Legal Authority

The system implements the legal requirements enacted under:
- **The Legal Metrology Act, 2009 (Act No. 1 of 2010)**
- **The Legal Metrology (Packaged Commodities) Rules, 2011 (as amended)**
- **Advisory Guidelines on E-Commerce and Unit Sale Price (USP) Amendments (2021 & 2022)**

> **Statutory Disclaimer & Authority Boundary**:
> Automated evaluations performed by the system are strictly empirical and advisory. Final statutory authority to determine non-compliance, issue compounding notices, or initiate seizure under Section 18 / Section 36 of the Act resides solely with the designated **Legal Metrology Officer (LMO)**.

---

## 2. Rulepack `lmpc_2011_amd2023_v1.0`

Clause numbers follow the consolidated text of the Rules. The source of truth is `src/supabase/seedData.ts`.

| Rule ID | Clause | What is checked |
|---|---|---|
| `LM-PC-R06-MFR` | 6(1)(a), 10 (food: FSS Reg. 5(6)) | Name and complete address of manufacturer / packer / importer |
| `LM-PC-R06-COMMON-NAME` | 6(1)(b) | Common or generic name |
| `LM-PC-R06-QTY` | 6(1)(c), 11, 12(6), 13 | Standard unit, right unit for the size, no vague qualifier |
| `LM-PC-R06-MRP` | 6(1)(e) | MRP inclusive of all taxes |
| `LM-PC-R06-DATE` | 6(1)(d) (food: FSS Reg. 5(10)) | Month and year of manufacture |
| `LM-PC-R06-CARE` | 6(2) | Consumer complaint contact |
| `LM-PC-R06-ORIGIN` | 6(1)(aa) | Country of origin, imported products only |
| `LM-PC-R06-IMPORTER` | 6(1)(a), 10(1) | Importer name and address, imported products only |
| `LM-PC-R06-USP` | 6(11) | Unit sale price; compared with MRP / quantity |
| `LM-PC-DATE-LOGIC` | 6(1)(d), (da) | No future manufacture date, no expiry on or before manufacture |
| `LM-PC-R18-TAMPER` | 18(5), 18(6), 6(3), 9(1)(a) | Officer's physical checklist |

---

## 3. Standard Units of Weight & Measure (Rule 13 & Second Schedule)

Standard units permitted under the Legal Metrology (National Standards) Rules:
- **Mass / Weight**:
  - Less than 1 kg: `g` or `gram`
  - 1 kg or more: `kg` or `kilogram`
- **Volume**:
  - Less than 1 liter: `ml` or `millilitre`
  - 1 liter or more: `l` or `L` or `litre`
- **Length**:
  - Less than 1 meter: `cm` or `mm`
  - 1 meter or more: `m` or `metre`
- **Number**:
  - Count of items: `N` or `U`

*Violations are flagged for unauthorized abbreviations such as `gms`, `kilos`, `ml.`, `ltrs`, or `qty`.*

---

## 4. Exemptions

An exemption applies only when the net quantity itself is verified.

- **Rule 26(a)**: 10 g / 10 mL or less exempts the pack from all the Rules, except tobacco and pan masala.
- **Rule 3(a), (b)**: more than 25 kg / 25 L, or cement, fertiliser and farm produce above 50 kg.
- **Rule 3(c)**: packs meant for industrial or institutional consumers.

---

## 5. Verdicts

Every result has a `status` of `pass`, `fail`, `unverified` or `exempt`. The finer `result` (`NOT_OBSERVED`, `UNCLEAR`, `MANUAL_REVIEW`) explains why something is unverified.

One function, `gateVerdict` in `rulesEngine.ts`, decides whether evidence is good enough:

- `pass` needs a verified reading: confidence 0.70 or more from a clear photo, or an officer's confirmation.
- `fail` needs confidence 0.90 or more from a clear photo, or an officer's confirmation.
- A finding that rests on something being **absent or malformed** (no tax clause, no allergen line, wrong number of licence digits) always needs an officer. OCR that missed a word looks the same as a label without it.
- Everything else is `unverified`. It is never counted as a violation.

---

## 6. Officer decisions

A field can be confirmed, corrected, marked unreadable, or marked not on the pack, with a reason code. Only "not on the pack" turns a missing declaration into a violation. A rule verdict can also be overridden with a reason and a note. Each decision is written to the audit log with the machine's original reading.

---

## 7. FSSAI Food Labelling Rules (Food & Beverages)

Commodities classified as `FOOD` or `BEVERAGES` are additionally evaluated against 7 FSSAI label rules (`FSSAI-LICENSE`, `FSSAI-VEG-SYMBOL`, `FSSAI-INGREDIENTS`, `FSSAI-NUTRITION`, `FSSAI-EXPIRY`, `FSSAI-ALLERGEN`, `FSSAI-BATCH`) under the Food Safety and Standards Act, 2006 and FSS (Labelling and Display) Regulations, 2020. See [fssai-compliance.md](fssai-compliance.md) for the full framework, and the in-app **FSSAI Guide** page for officer reference.
