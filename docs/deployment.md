# Legal Metrology & FSSAI Compliance Scanner — Deployment Guide

## 1. Environment Configuration

Create a `.env` file in the project root:

```env
# Groq Vision API Key (Required for Multimodal Label OCR Extraction)
# SERVER-SIDE ONLY — never use a VITE_ prefix; VITE_* values are inlined into
# the public browser bundle and the key would leak to all visitors.
GROQ_API_KEY=your_groq_api_key_here

# Optional: Groq Vision Model Override (defaults to qwen/qwen3.8-27b)
GROQ_MODEL=qwen/qwen3.8-27b

# Supabase Credentials (Optional for local fallback, required for cloud sync)
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your_supabase_anon_key_here
```

---

## 2. Supabase Setup (Database & Storage)

1. **Create Supabase Project**:
   Log in to [Supabase Console](https://app.supabase.com) and create a new project.
2. **Run the migrations** in the **SQL Editor**, in this order:
   - `src/supabase/migration.sql`: tables, seed accounts and storage buckets.
   - `src/supabase/truth_in_v2.sql`: rulepacks, audit log, finalization lock, per-officer RLS and private buckets. Safe to run again.
3. Set `VITE_OFFLINE_MODE=false` with the URL and anon key, then rebuild.

`schema.sql` and `fssai_rules.sql` are the older layout and are not needed.

---

## 3. Local Development

```bash
# 1. Install dependencies
npm install

# 2. Run local Express + Vite development server
npm run dev
```

The application and `/api/*` vision endpoints will be accessible at **`http://localhost:3000`**.

---

## 4. Production Build & Deployment

### 4.1. Vercel Deployment

The repository includes `vercel.json` and the serverless vision endpoint at `api/ai/analyze-labels.ts`.

1. Install Vercel CLI or import the repository on the [Vercel Dashboard](https://vercel.com).
2. Confirm Build Command is `vite build` and Output Directory is `dist` (configured automatically via `vercel.json`).
3. Add Environment Variables in **Project Settings > Environment Variables** (server-side keys must **NOT** use the `VITE_` prefix):
   - `GROQ_API_KEY` (server-side only — never `VITE_GROQ_API_KEY`)
   - `GROQ_MODEL` *(optional — defaults to `qwen/qwen3.8-27b`)*
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
4. Deploy:
   ```bash
   npx vercel --prod
   ```

### 4.2. Node / Docker Container Deployment

To run the full-stack Express + static bundle in a single Node 20 container:

```dockerfile
# Stage 1: Build client & server bundles
FROM node:20-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

# Stage 2: Run Express production server
FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=builder /app/dist ./dist
EXPOSE 3000
CMD ["npm", "start"]
```

Pass `GROQ_API_KEY` (and optional `GROQ_MODEL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`) via runtime/build environment variables. The server listens on port `3000`.

---

## 5. Offline & Fallback Resiliency

If Supabase credentials are missing or the backend database is unreachable:
- The system automatically engages **LocalStorage Mode**.
- Image files are stored locally as Base64 data URIs.
- All inspections, Legal Metrology + FSSAI rules, commodity categories, and report versions persist in browser storage.
- Full inspection scanning, AI label extraction (when `GROQ_API_KEY` or an officer-supplied API key header is configured), deterministic compliance evaluation, and PDF/DOCX report generation continue to operate without disruption.
