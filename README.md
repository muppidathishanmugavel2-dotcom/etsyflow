# EtsyFlow — Automated Digital Product Selling Platform

EtsyFlow is a production-ready Next.js + Supabase + PGMQ SaaS dashboard that converts a collection of 1,000–5,000 digital files in Google Drive into sellable, SEO-optimized digital products on an existing Etsy shop.

## Architecture

- **Frontend & API**: Next.js 16 App Router, TypeScript, Tailwind CSS v4, Lucide icons
- **Database, Auth, Storage, Queues**: Supabase PostgreSQL (19 tables with RLS), Supabase Auth, private Storage buckets (`drive-imports`, `product-packages`, `product-previews`), and PGMQ (`10` independent queues)
- **Integrations**:
  - Google Drive API v3 (read-only OAuth 2.0, paginated scanning, Changes API incremental sync, chunked streaming to Supabase Storage)
  - Etsy Open API v3 (OAuth 2.0 + PKCE, draft digital listings, image uploads, digital file uploads, active publishing, incremental receipt/order sync)
  - Interchangeable AI Provider (`openai`, `anthropic`, `gemini`, or `custom` OpenAI-compatible)
- **Processing**: `archiver` + `yauzl` (ZIP packaging, splitting under Etsy's 20 MB / 5-file limits, ZIP-bomb & path-traversal protection), `pdf-lib` (buyer instructions PDF), `sharp` (2000×1600 preview image generation)

## Setup Instructions

1. **Clone & Install**
   ```bash
   npm install
   ```

2. **Configure Environment Variables**
   Copy `.env.example` to `.env` and fill in your credentials:
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`
   - `TOKEN_ENCRYPTION_KEY` (generate a 64-char hex key, e.g. `openssl rand -hex 32`)
   - `CRON_SECRET` (random secret for Vercel Cron routes)
   - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`
   - `ETSY_API_KEYSTRING`, `ETSY_SHARED_SECRET`, `ETSY_REDIRECT_URI`
   - `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL`
   - Keep `ETSY_SANDBOX_MODE=true` until you have verified a test listing.

3. **Apply Supabase Migrations**
   Run the SQL migrations in `supabase/migrations/` in order:
   - `0001_initial_schema.sql`
   - `0002_pgmq_queues.sql`

4. **Run Locally**
   ```bash
   npm run dev
   ```

5. **Run Tests & Verification**
   ```bash
   npm test
   npm run typecheck
   npm run lint
   npm run build
   ```

6. **Deploy to Vercel**
   Push to GitHub (`etsyflow`) and import into Vercel. `vercel.json` configures the `/api/cron/process-queues`, `/api/cron/drive-sync`, and `/api/cron/order-sync` schedules.
