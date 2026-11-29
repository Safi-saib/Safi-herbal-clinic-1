# Safi Natural Care Clinic — Clinic Management System

Presented by **SYSTECH · SAFI SYSTEMS**.

An offline-first, trilingual (English / پښتو / دری) clinic & pharmacy management platform featuring patient records, appointments, consultations, dispensing, inventory with low-stock and expiry alerts, multi-currency Qarz (credit) ledger, 80mm thermal receipts, accounting, automated backups, and role-based audit logging.

## Run locally

```bash
npm install
npm run dev        # http://localhost:3000
npm run build      # type-check and production build
```

## Storage & Authentication

- **Local browser mode (default when `.env` is empty):** Data is stored in the browser (`localStorage` + IndexedDB). First visit prompts the owner to create the admin account and save a one-time recovery code.
- **Supabase + Vercel production mode:** Copy `.env.example` to `.env` (or add the variables in Vercel Project Settings), run `supabase/schema.sql` in the Supabase SQL Editor, and sign up as the clinic owner. Full step-by-step instructions are in [`DEPLOYMENT.md`](./DEPLOYMENT.md).

## Clinic & Brand Configuration

Clinic details, Kabul location, clinical scope, Faith & Healing verse, and legal statement live in `src/config/brand.ts` and are editable inside **Admin → Clinic settings**.
