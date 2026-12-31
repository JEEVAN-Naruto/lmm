<img src="public/logo.png" alt="Truth_in: Verify every label" width="220">

# Truth_in: Legal Metrology & FSSAI label inspection

An enterprise field-inspection and regulatory compliance platform for **Legal Metrology Officers (LMOs)** and **Food Safety Officers (FSOs)** in India. The application automates multi-angle package label extraction and evaluates statutory compliance under the **Legal Metrology Act, 2009**, the **Legal Metrology (Packaged Commodities) Rules, 2011**, and the **Food Safety and Standards (Labelling and Display) Regulations, 2020**.

---

## How it works

1. **Capture**: guided surfaces, 5-frame burst that keeps the sharpest frame (plus one that recovers glare), SHA-256, GPS and IST/UTC time fixed on the device.
2. **Quality gate**: clear photos go straight on. Dim, blurred, tilted, sideways or glary ones are restored on a copy. Hopeless ones ask for a retake.
3. **Extract**: a full-frame pass, then a second look at each important field. Readings that disagree go to the officer.
4. **Review**: original and enhanced crops side by side, corrections with reason codes, and a tamper checklist.
5. **Rules**: versioned rulepacks, date arithmetic and exemptions. No AI is involved in a verdict.
6. **Report**: PDF and DOCX with premises, each violation beside its photo evidence, and image hashes.
7. **Audit**: append-only, hash-chained log. A finalized inspection is locked.

Everything works offline. Writes wait in a queue on the device and are delivered when the server is reachable again.

See [docs/truth-in-v2.md](docs/truth-in-v2.md) for what was built against the specification and its known limits.

---

## Tech Stack

| Layer | Technologies |
|---|---|
| **Frontend** | React 19, TypeScript, Tailwind CSS 4, Vite 6, Lucide React |
| **Backend / API** | Express (`server.ts`) for local/Node hosting; Vercel Serverless Functions (`api/ai/analyze-labels.ts`) |
| **Vision OCR** | Groq OpenAI-compatible Multimodal API (`qwen/qwen3.8-27b` default) |
| **Database & Storage** | Supabase (`@supabase/supabase-js` — PostgreSQL, Auth, Storage) + offline `LocalStorage` fallback |
| **Reporting** | Client-side submission-ready PDF & WordprocessingML (`.doc`/`.docx`) generator |

---

## Environment Variables

Create a `.env` file in the project root:

```env
# Set to false to use the vision model. With true (the default) nothing leaves this machine.
OFFLINE_MODE=false

# Groq Vision API Key (server-side only, NEVER prefix with VITE_)
GROQ_API_KEY=your_groq_api_key_here

# Optional: Override Groq vision model (defaults to qwen/qwen3.8-27b)
GROQ_MODEL=qwen/qwen3.8-27b

# Optional: Supabase Cloud Sync (falls back to LocalStorage offline mode if omitted)
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your_supabase_anon_key_here
```

---

## Run Locally

**Prerequisites:** Node.js 20+

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Configure `.env`:**
   Optional. Without it the app runs fully offline. For the Groq vision model set `OFFLINE_MODE=false` and `GROQ_API_KEY`.
3. **Start the development server:**
   ```bash
   npm run dev
   ```
   Open **`http://localhost:3000`** in your browser (`server.ts` serves both the `/api/*` endpoints and Vite frontend middleware on port `3000`).

### Additional Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start Express API + Vite dev server at `http://localhost:3000` |
| `npm run build` | Build production frontend (`dist/`) and bundle server (`dist/server.cjs`) |
| `npm start` | Run bundled production Express server on port `3000` |
| `npm run lint` | Type-check the project with `tsc --noEmit` |
| `npm test` | Rules, custody, image pipeline and vision-model tests |
| `npm run benchmark` | Field accuracy, unverified rate and false-violation rate against golden labels |

---

## Documentation

Detailed technical and statutory documentation is available in [`docs/`](docs/):

- [**System Architecture**](docs/architecture.md) — End-to-end data flow, subsystems, and security model
- [**Compliance & Rules Engine Logic**](docs/compliance-logic.md) — Deterministic Legal Metrology evaluation and exemption rules
- [**FSSAI Food Safety Compliance**](docs/fssai-compliance.md) — FSSAI Reg 5 sub-clauses, allergen/nutrition logic, licensing tiers, and interactive checklist
- [**Database Schema**](docs/schema.md) — Supabase PostgreSQL tables, relationships, and storage buckets
- [**Deployment Guide**](docs/deployment.md) — Environment setup, Supabase SQL seeding, Vercel, Netlify, and Docker instructions
