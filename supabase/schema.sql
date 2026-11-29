-- ============================================
-- SYSTECH CLINIC MANAGEMENT SYSTEM - SUPABASE SCHEMA
-- Production-ready multi-clinic schema with Supabase Auth & Row Level Security (RLS).
-- Run once in the Supabase SQL Editor.
-- ============================================

-- ============================================
-- 1. CLINICS & MEMBERSHIP (RBAC)
-- ============================================
CREATE TABLE IF NOT EXISTS public.clinics (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT,
  address TEXT,
  default_currency TEXT DEFAULT 'AFN' CHECK (default_currency IN ('AFN', 'USD', 'PKR', 'IRT')),
  exchange_rates JSONB NOT NULL DEFAULT '{"AFN": 1, "USD": 70, "PKR": 0.25, "IRT": 0.0012}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.clinic_members (
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'doctor', 'pharmacist', 'reception')),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (clinic_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_clinic_members_user ON public.clinic_members(user_id) WHERE active = TRUE;

-- ============================================
-- 2. SECURITY DEFINER ACCESS HELPERS (PINNED search_path)
-- ============================================
CREATE OR REPLACE FUNCTION public.user_has_clinic_access(target_clinic_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.clinic_members cm
    WHERE cm.clinic_id = target_clinic_id
      AND cm.user_id = auth.uid()
      AND cm.active = TRUE
  );
$$;

CREATE OR REPLACE FUNCTION public.user_has_clinic_role(target_clinic_id UUID, allowed_roles TEXT[])
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.clinic_members cm
    WHERE cm.clinic_id = target_clinic_id
      AND cm.user_id = auth.uid()
      AND cm.active = TRUE
      AND cm.role = ANY(allowed_roles)
  );
$$;

-- Atomic clinic creation: creates a clinic and assigns the signed-in caller as owner.
CREATE OR REPLACE FUNCTION public.create_clinic_with_owner(
  clinic_name TEXT,
  clinic_phone TEXT DEFAULT NULL,
  clinic_address TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_clinic_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required to create a clinic.';
  END IF;

  INSERT INTO public.clinics (name, phone, address)
  VALUES (trim(clinic_name), clinic_phone, clinic_address)
  RETURNING id INTO new_clinic_id;

  INSERT INTO public.clinic_members (clinic_id, user_id, role, active)
  VALUES (new_clinic_id, auth.uid(), 'owner', TRUE);

  RETURN new_clinic_id;
END;
$$;

REVOKE ALL ON FUNCTION public.user_has_clinic_access(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.user_has_clinic_role(UUID, TEXT[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_clinic_with_owner(TEXT, TEXT, TEXT) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.user_has_clinic_access(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.user_has_clinic_role(UUID, TEXT[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_clinic_with_owner(TEXT, TEXT, TEXT) TO authenticated;

-- ============================================
-- 3. CORE CLINICAL & PHARMACY TABLES
-- ============================================
CREATE TABLE IF NOT EXISTS public.patients (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT,
  address TEXT,
  created_by UUID DEFAULT auth.uid() REFERENCES auth.users(id),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_patients_clinic ON public.patients(clinic_id);
CREATE INDEX IF NOT EXISTS idx_patients_name ON public.patients(name);
CREATE INDEX IF NOT EXISTS idx_patients_phone ON public.patients(phone);

-- ============================================
-- QARZ (CREDIT) LEDGER TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS public.qarz_ledger (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  entity_type TEXT CHECK (entity_type IN ('patient', 'supplier')) NOT NULL,
  entity_id TEXT NOT NULL,
  entity_name TEXT,
  transaction_type TEXT CHECK (transaction_type IN ('debit', 'credit', 'payment')) NOT NULL,
  amount DECIMAL(12, 2) NOT NULL CHECK (amount > 0),
  currency TEXT DEFAULT 'AFN' CHECK (currency IN ('AFN', 'USD', 'PKR', 'IRT')),
  exchange_rate DECIMAL(12, 6) DEFAULT 1.0 CHECK (exchange_rate > 0),
  description TEXT,
  reference_id UUID,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  created_by UUID DEFAULT auth.uid() REFERENCES auth.users(id)
);

CREATE INDEX IF NOT EXISTS idx_qarz_clinic ON public.qarz_ledger(clinic_id);
CREATE INDEX IF NOT EXISTS idx_qarz_entity ON public.qarz_ledger(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_qarz_date ON public.qarz_ledger(created_at DESC);

-- ============================================
-- MEDICINE INVENTORY TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS public.medicines (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  name_en TEXT NOT NULL,
  name_ps TEXT,
  name_fa TEXT,
  generic_name TEXT,
  category TEXT,
  unit TEXT DEFAULT 'Tablet',
  batch_number TEXT,
  manufacturer TEXT,
  cost_price DECIMAL(10, 2) DEFAULT 0 CHECK (cost_price >= 0),
  selling_price DECIMAL(10, 2) NOT NULL CHECK (selling_price >= 0),
  currency TEXT DEFAULT 'AFN' CHECK (currency IN ('AFN', 'USD', 'PKR', 'IRT')),
  quantity_in_stock INTEGER DEFAULT 0 CHECK (quantity_in_stock >= 0),
  low_stock_threshold INTEGER DEFAULT 10 CHECK (low_stock_threshold >= 0),
  expiry_date DATE,
  location TEXT,
  barcode TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_medicines_clinic ON public.medicines(clinic_id);
CREATE INDEX IF NOT EXISTS idx_medicines_name ON public.medicines(name_en);
CREATE INDEX IF NOT EXISTS idx_medicines_expiry ON public.medicines(expiry_date);
CREATE INDEX IF NOT EXISTS idx_medicines_stock ON public.medicines(quantity_in_stock);

-- ============================================
-- INVENTORY TRANSACTIONS (AUDIT LOG)
-- ============================================
CREATE TABLE IF NOT EXISTS public.inventory_transactions (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  medicine_id UUID NOT NULL REFERENCES public.medicines(id) ON DELETE CASCADE,
  transaction_type TEXT CHECK (transaction_type IN ('purchase', 'sale', 'adjustment', 'return')) NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_cost DECIMAL(10, 2),
  unit_price DECIMAL(10, 2),
  total_amount DECIMAL(12, 2),
  currency TEXT DEFAULT 'AFN' CHECK (currency IN ('AFN', 'USD', 'PKR', 'IRT')),
  reference_number TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  created_by UUID DEFAULT auth.uid() REFERENCES auth.users(id)
);

CREATE INDEX IF NOT EXISTS idx_inventory_clinic ON public.inventory_transactions(clinic_id);
CREATE INDEX IF NOT EXISTS idx_inventory_medicine ON public.inventory_transactions(medicine_id);
CREATE INDEX IF NOT EXISTS idx_inventory_date ON public.inventory_transactions(created_at DESC);

-- ============================================
-- HYBRID JSONB COLLECTION STORE (CLINIC-SCOPED)
-- ============================================
CREATE TABLE IF NOT EXISTS public.clinic_records (
  clinic_id UUID NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  collection TEXT NOT NULL,
  id TEXT NOT NULL,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (clinic_id, collection, id)
);

-- ============================================
-- 4. ROW LEVEL SECURITY (RLS) POLICIES
-- Enforces per-clinic tenant isolation and role-based access via Supabase Auth.
-- ============================================
ALTER TABLE public.clinics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qarz_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medicines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinic_records ENABLE ROW LEVEL SECURITY;

-- Remove legacy demo policy if present
DROP POLICY IF EXISTS "demo anon full access" ON public.clinic_records;

-- Clinics: members can view their clinic; only owners/admins can update clinic profile & exchange rates
DROP POLICY IF EXISTS "clinics_select_member" ON public.clinics;
CREATE POLICY "clinics_select_member"
  ON public.clinics FOR SELECT TO authenticated
  USING (public.user_has_clinic_access(id));

DROP POLICY IF EXISTS "clinics_update_admin" ON public.clinics;
CREATE POLICY "clinics_update_admin"
  ON public.clinics FOR UPDATE TO authenticated
  USING (public.user_has_clinic_role(id, ARRAY['owner', 'admin']))
  WITH CHECK (public.user_has_clinic_role(id, ARRAY['owner', 'admin']));

-- Clinic members: staff can view coworkers in their clinic; only owners/admins can manage memberships
DROP POLICY IF EXISTS "members_select_clinic" ON public.clinic_members;
CREATE POLICY "members_select_clinic"
  ON public.clinic_members FOR SELECT TO authenticated
  USING (public.user_has_clinic_access(clinic_id));

DROP POLICY IF EXISTS "members_manage_admin" ON public.clinic_members;
CREATE POLICY "members_manage_admin"
  ON public.clinic_members FOR ALL TO authenticated
  USING (public.user_has_clinic_role(clinic_id, ARRAY['owner', 'admin']))
  WITH CHECK (public.user_has_clinic_role(clinic_id, ARRAY['owner', 'admin']));

-- Patients: active clinic staff can read/insert/update; only owners/admins can delete
DROP POLICY IF EXISTS "patients_select_clinic" ON public.patients;
CREATE POLICY "patients_select_clinic"
  ON public.patients FOR SELECT TO authenticated
  USING (public.user_has_clinic_access(clinic_id));

DROP POLICY IF EXISTS "patients_insert_staff" ON public.patients;
CREATE POLICY "patients_insert_staff"
  ON public.patients FOR INSERT TO authenticated
  WITH CHECK (
    public.user_has_clinic_role(clinic_id, ARRAY['owner', 'admin', 'doctor', 'reception'])
    AND (created_by IS NULL OR created_by = auth.uid())
  );

DROP POLICY IF EXISTS "patients_update_staff" ON public.patients;
CREATE POLICY "patients_update_staff"
  ON public.patients FOR UPDATE TO authenticated
  USING (public.user_has_clinic_role(clinic_id, ARRAY['owner', 'admin', 'doctor', 'reception']))
  WITH CHECK (public.user_has_clinic_role(clinic_id, ARRAY['owner', 'admin', 'doctor', 'reception']));

DROP POLICY IF EXISTS "patients_delete_admin" ON public.patients;
CREATE POLICY "patients_delete_admin"
  ON public.patients FOR DELETE TO authenticated
  USING (public.user_has_clinic_role(clinic_id, ARRAY['owner', 'admin']));

-- Qarz Ledger: clinic members can view; owner/admin/reception/pharmacist can record; ledger is append-only (only owner/admin can delete)
DROP POLICY IF EXISTS "qarz_select_clinic" ON public.qarz_ledger;
CREATE POLICY "qarz_select_clinic"
  ON public.qarz_ledger FOR SELECT TO authenticated
  USING (public.user_has_clinic_access(clinic_id));

DROP POLICY IF EXISTS "qarz_insert_finance" ON public.qarz_ledger;
CREATE POLICY "qarz_insert_finance"
  ON public.qarz_ledger FOR INSERT TO authenticated
  WITH CHECK (
    public.user_has_clinic_role(clinic_id, ARRAY['owner', 'admin', 'reception', 'pharmacist'])
    AND (created_by IS NULL OR created_by = auth.uid())
  );

DROP POLICY IF EXISTS "qarz_delete_admin" ON public.qarz_ledger;
CREATE POLICY "qarz_delete_admin"
  ON public.qarz_ledger FOR DELETE TO authenticated
  USING (public.user_has_clinic_role(clinic_id, ARRAY['owner', 'admin']));

-- Medicines: all clinic members can view stock; owner/admin/pharmacist can insert/update; only owner/admin can delete
DROP POLICY IF EXISTS "medicines_select_clinic" ON public.medicines;
CREATE POLICY "medicines_select_clinic"
  ON public.medicines FOR SELECT TO authenticated
  USING (public.user_has_clinic_access(clinic_id));

DROP POLICY IF EXISTS "medicines_write_pharmacy" ON public.medicines;
CREATE POLICY "medicines_write_pharmacy"
  ON public.medicines FOR INSERT TO authenticated
  WITH CHECK (public.user_has_clinic_role(clinic_id, ARRAY['owner', 'admin', 'pharmacist']));

DROP POLICY IF EXISTS "medicines_update_pharmacy" ON public.medicines;
CREATE POLICY "medicines_update_pharmacy"
  ON public.medicines FOR UPDATE TO authenticated
  USING (public.user_has_clinic_role(clinic_id, ARRAY['owner', 'admin', 'pharmacist']))
  WITH CHECK (public.user_has_clinic_role(clinic_id, ARRAY['owner', 'admin', 'pharmacist']));

DROP POLICY IF EXISTS "medicines_delete_admin" ON public.medicines;
CREATE POLICY "medicines_delete_admin"
  ON public.medicines FOR DELETE TO authenticated
  USING (public.user_has_clinic_role(clinic_id, ARRAY['owner', 'admin']));

-- Inventory Transactions (Audit Log): append-only for pharmacy/admin; no updates/deletes
DROP POLICY IF EXISTS "inv_tx_select_clinic" ON public.inventory_transactions;
CREATE POLICY "inv_tx_select_clinic"
  ON public.inventory_transactions FOR SELECT TO authenticated
  USING (public.user_has_clinic_access(clinic_id));

DROP POLICY IF EXISTS "inv_tx_insert_pharmacy" ON public.inventory_transactions;
CREATE POLICY "inv_tx_insert_pharmacy"
  ON public.inventory_transactions FOR INSERT TO authenticated
  WITH CHECK (
    public.user_has_clinic_role(clinic_id, ARRAY['owner', 'admin', 'pharmacist'])
    AND (created_by IS NULL OR created_by = auth.uid())
  );

-- Hybrid clinic_records: strictly scoped by clinic_id membership
DROP POLICY IF EXISTS "clinic_records_select_member" ON public.clinic_records;
CREATE POLICY "clinic_records_select_member"
  ON public.clinic_records FOR SELECT TO authenticated
  USING (public.user_has_clinic_access(clinic_id));

DROP POLICY IF EXISTS "clinic_records_write_member" ON public.clinic_records;
CREATE POLICY "clinic_records_write_member"
  ON public.clinic_records FOR INSERT TO authenticated
  WITH CHECK (public.user_has_clinic_access(clinic_id));

DROP POLICY IF EXISTS "clinic_records_update_member" ON public.clinic_records;
CREATE POLICY "clinic_records_update_member"
  ON public.clinic_records FOR UPDATE TO authenticated
  USING (public.user_has_clinic_access(clinic_id))
  WITH CHECK (public.user_has_clinic_access(clinic_id));

DROP POLICY IF EXISTS "clinic_records_delete_admin" ON public.clinic_records;
CREATE POLICY "clinic_records_delete_admin"
  ON public.clinic_records FOR DELETE TO authenticated
  USING (public.user_has_clinic_role(clinic_id, ARRAY['owner', 'admin']));
