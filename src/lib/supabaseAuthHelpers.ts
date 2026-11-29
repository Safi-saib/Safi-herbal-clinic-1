import { CLINIC_PROFILE } from '../config/brand';
import type { Role, UserRecord } from './types';

export type SupabaseClinicRole = 'owner' | 'admin' | 'doctor' | 'pharmacist' | 'reception';

export interface SupabaseMemberRow {
  clinic_id: string;
  role: SupabaseClinicRole;
  active?: boolean;
}

export interface CloudAuthUserLike {
  id: string;
  email?: string | null;
  created_at?: string;
  user_metadata?: Record<string, unknown> | null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateCloudCredentials(email: string, password: string, requireMinLength = true): void {
  const trimmedEmail = email.trim();
  if (!trimmedEmail || !EMAIL_RE.test(trimmedEmail)) {
    throw new Error('Enter a valid email address.');
  }
  if (!password) {
    throw new Error('Enter your password.');
  }
  if (requireMinLength && password.length < 8) {
    throw new Error('Use at least 8 characters for the password.');
  }
}

export function mapSupabaseRoleToAppRole(role: string | null | undefined): Role {
  if (role === 'owner' || role === 'admin') return 'owner';
  return 'staff';
}

export function buildClinicBootstrapRpcParams() {
  return {
    clinic_name: CLINIC_PROFILE.name,
    clinic_phone: CLINIC_PROFILE.phone,
    clinic_address: CLINIC_PROFILE.location,
  };
}

export function buildCloudUserRecord(authUser: CloudAuthUserLike, member: SupabaseMemberRow): UserRecord {
  const metaName = typeof authUser.user_metadata?.display_name === 'string'
    ? authUser.user_metadata.display_name.trim()
    : '';
  const email = (authUser.email ?? '').trim();
  const fallbackName = email.includes('@') ? email.split('@')[0] : 'Clinic User';

  return {
    id: authUser.id,
    createdAt: authUser.created_at ?? new Date().toISOString(),
    username: email || authUser.id,
    displayName: metaName || fallbackName,
    role: mapSupabaseRoleToAppRole(member.role),
    passwordHash: '',
    salt: '',
    active: member.active !== false,
    expiresAt: null,
  };
}

export function formatSupabaseAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return 'Incorrect email or password.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Please confirm your email address using the link sent to your inbox, then sign in.';
  }
  if (lower.includes('user already registered')) {
    return 'An account with this email already exists. Switch to Sign in instead.';
  }
  if (lower.includes('rate limit')) {
    return 'Too many attempts right now. Please wait a minute and try again.';
  }
  return message || 'Authentication failed. Please try again.';
}
