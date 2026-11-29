import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import healthHandler from '../api/health.ts';
import {
  buildClinicBootstrapRpcParams,
  buildCloudUserRecord,
  formatSupabaseAuthError,
  mapSupabaseRoleToAppRole,
  validateCloudCredentials,
} from '../src/lib/supabaseAuthHelpers.ts';

const root = process.cwd();

test('supabase/schema.sql defines all 7 tables, RLS policies, TEXT entity_id on qarz_ledger, and authenticated RPC grants', () => {
  const sql = fs.readFileSync(path.join(root, 'supabase', 'schema.sql'), 'utf8');

  const requiredTables = [
    'public.clinics',
    'public.clinic_members',
    'public.patients',
    'public.qarz_ledger',
    'public.medicines',
    'public.inventory_transactions',
    'public.clinic_records',
  ];
  for (const table of requiredTables) {
    assert.ok(sql.includes(`CREATE TABLE IF NOT EXISTS ${table}`), `Missing table ${table}`);
    assert.ok(sql.includes(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;`), `Missing RLS on ${table}`);
  }

  assert.match(sql, /entity_id\s+TEXT\s+NOT\s+NULL/i, 'qarz_ledger.entity_id must be TEXT to support manual accounts');
  assert.ok(sql.includes('CREATE OR REPLACE FUNCTION public.create_clinic_with_owner'));
  assert.ok(sql.includes('GRANT EXECUTE ON FUNCTION public.create_clinic_with_owner(TEXT, TEXT, TEXT) TO authenticated;'));
  assert.ok(sql.includes('GRANT EXECUTE ON FUNCTION public.user_has_clinic_access(UUID) TO authenticated;'));
  assert.ok(sql.includes('GRANT EXECUTE ON FUNCTION public.user_has_clinic_role(UUID, TEXT[]) TO authenticated;'));
});

test('vercel.json configures Vite build and preserves /api/* serverless routes outside SPA fallback rewrite', () => {
  const vercelCfg = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8')) as {
    framework?: string;
    buildCommand?: string;
    outputDirectory?: string;
    rewrites?: Array<{ source: string; destination: string }>;
  };

  assert.equal(vercelCfg.framework, 'vite');
  assert.equal(vercelCfg.buildCommand, 'npm run build');
  assert.equal(vercelCfg.outputDirectory, 'dist');
  assert.ok(Array.isArray(vercelCfg.rewrites) && vercelCfg.rewrites.length > 0);
  assert.equal(vercelCfg.rewrites[0].source, '/((?!api/).*)');
  assert.equal(vercelCfg.rewrites[0].destination, '/index.html');
});

test('supabaseAuthHelpers validates credentials, maps roles, and bootstraps Safi Natural Care Clinic', () => {
  assert.throws(() => validateCloudCredentials('not-an-email', 'secret123'), /valid email/i);
  assert.throws(() => validateCloudCredentials('owner@safihealthcare.com', 'short', true), /8 characters/i);
  assert.doesNotThrow(() => validateCloudCredentials('owner@safihealthcare.com', 'StrongPass123', true));

  assert.equal(mapSupabaseRoleToAppRole('owner'), 'owner');
  assert.equal(mapSupabaseRoleToAppRole('admin'), 'owner');
  assert.equal(mapSupabaseRoleToAppRole('doctor'), 'staff');
  assert.equal(mapSupabaseRoleToAppRole('pharmacist'), 'staff');

  const rpcParams = buildClinicBootstrapRpcParams();
  assert.equal(rpcParams.clinic_name, 'Safi Natural Care Clinic');
  assert.equal(rpcParams.clinic_phone, '+93780299299');
  assert.equal(rpcParams.clinic_address, 'Kabul, Afghanistan');

  const record = buildCloudUserRecord(
    { id: 'user-1', email: 'dr.safi@safihealthcare.com', user_metadata: { display_name: 'Dr. Safi' } },
    { clinic_id: 'clinic-1', role: 'owner', active: true },
  );
  assert.equal(record.displayName, 'Dr. Safi');
  assert.equal(record.role, 'owner');
  assert.equal(record.username, 'dr.safi@safihealthcare.com');

  assert.match(formatSupabaseAuthError('Invalid login credentials'), /Incorrect email or password/i);
  assert.match(formatSupabaseAuthError('Email not confirmed'), /confirm your email/i);
});

test('Vercel /api/health handler returns ok JSON payload on GET and 405 on POST', () => {
  let statusCode = 0;
  let body = '';
  const headers: Record<string, string> = {};

  const mockRes = {
    set statusCode(code: number) {
      statusCode = code;
    },
    get statusCode() {
      return statusCode;
    },
    setHeader(k: string, v: string) {
      headers[k.toLowerCase()] = v;
    },
    end(chunk?: string) {
      body = chunk ?? '';
    },
  } as unknown as ServerResponse;

  healthHandler({ method: 'GET' } as IncomingMessage, mockRes);
  assert.equal(statusCode, 200);
  const parsed = JSON.parse(body) as { ok: boolean; model: string; configured: boolean };
  assert.equal(parsed.ok, true);
  assert.equal(typeof parsed.model, 'string');
  assert.equal(typeof parsed.configured, 'boolean');

  healthHandler({ method: 'POST' } as IncomingMessage, mockRes);
  assert.equal(statusCode, 405);
});
