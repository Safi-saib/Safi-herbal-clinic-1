# Deploying Safi Natural Care Clinic (SYSTECH · SAFI SYSTEMS) to Supabase + Vercel

This repository is pre-configured for zero-friction deployment to **Supabase** (PostgreSQL + Auth + Row Level Security) and **Vercel** (Vite SPA + `/api/health` and `/api/chat` Serverless Functions).

## 1. Initialize Supabase (`supabase/schema.sql`)

1. Sign in to [supabase.com](https://supabase.com) and create a new project (e.g., `safi-natural-care-clinic`).
2. Wait ~2 minutes for PostgreSQL provisioning to complete.
3. Open **SQL Editor → New query** in the left sidebar.
4. Copy the entire contents of `supabase/schema.sql` from this repository, paste it into the editor, and click **Run**.
   - Creates `clinics`, `clinic_members`, `patients`, `qarz_ledger`, `medicines`, `inventory_transactions`, and `clinic_records`.
   - Enables Row Level Security (RLS) on every table and installs `create_clinic_with_owner()` so the first clinic owner automatically initializes their clinic workspace on sign-up.
5. Open **Project Settings → API** and copy:
   - **Project URL** (`https://<project-ref>.supabase.co`)
   - **anon / public key** (`eyJ...`)
6. Under **Authentication → URL Configuration**, set **Site URL** to your live Vercel URL (e.g. `https://safi-clinic.vercel.app`) once deployed, and add `https://<your-domain>/**` to **Redirect URLs**.

## 2. Link Repository & Deploy on Vercel

1. Push this repository to GitHub (via the GitHub button in AI Studio or `git push`).
2. Sign in to [vercel.com](https://vercel.com) → **Add New… → Project** → import your GitHub repository.
3. Vercel automatically detects `vercel.json`:
   - **Framework Preset:** Vite
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
   - **API Routes:** `/api/health` and `/api/chat` run as Vercel Serverless Functions.
4. Under **Environment Variables**, add:
   - `VITE_SUPABASE_URL` = your Supabase Project URL
   - `VITE_SUPABASE_ANON_KEY` = your Supabase anon public key
   - `GEMINI_API_KEY` *(optional)* = Google Gemini API key if you want the in-app **Product Guide** assistant active in production
5. Click **Deploy**.

## 3. First-Time Client Handover

1. Open your live Vercel URL (`https://<your-app>.vercel.app`).
2. Confirm `/api/health` returns `{ "ok": true, ... }`.
3. On the login screen (**Cloud database connected**), have the clinic owner click **Create account**, enter their full name, email, and an 8+ character password, and submit.
4. Once confirmed and signed in, the app automatically calls `create_clinic_with_owner` in Supabase, provisions **Safi Natural Care Clinic**, and opens with zero sample records ready for daily operations.
