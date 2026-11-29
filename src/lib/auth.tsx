import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { clearLocalData, setActiveClinicId, store } from './store';
import { isSupabaseConfigured, supabase } from './supabaseClient';
import { hashPassword, randomSalt, randomToken } from './crypto';
import { seedSampleData } from './seed';
import {
  buildClinicBootstrapRpcParams,
  buildCloudUserRecord,
  formatSupabaseAuthError,
  validateCloudCredentials,
  type CloudAuthUserLike,
  type SupabaseMemberRow,
} from './supabaseAuthHelpers';
import type { UserRecord } from './types';

interface SetupResult {
  row: UserRecord;
  recoveryCode: string;
}

export interface CloudSignupResult {
  requiresEmailConfirmation: boolean;
}

interface AuthContextValue {
  user: UserRecord | null;
  authMode: 'local' | 'supabase';
  clinicId: string | null;
  ownerExists: boolean;
  loading: boolean;
  signIn: (username: string, password: string) => Promise<void>;
  setupOwner: (name: string, username: string, password: string) => Promise<SetupResult>;
  signUpCloudOwner: (name: string, email: string, password: string) => Promise<CloudSignupResult>;
  sendCloudPasswordReset: (email: string) => Promise<void>;
  enterAfterSetup: (row: UserRecord) => void;
  resetWithRecoveryCode: (username: string, code: string, newPassword: string) => Promise<void>;
  signOut: () => void;
  refreshUser: () => Promise<void>;
  resetLocalDevice: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const SESSION_KEY = 'systech3:session';
let memorySession: string | null = null;

// Browsers can block sessionStorage inside embedded frames; keep a memory copy too.
function saveSession(id: string) {
  memorySession = id;
  try {
    sessionStorage.setItem(SESSION_KEY, id);
  } catch {
    /* blocked: memory copy is used */
  }
}
function loadSession(): string | null {
  try {
    return sessionStorage.getItem(SESSION_KEY) ?? memorySession;
  } catch {
    return memorySession;
  }
}
function clearSession() {
  memorySession = null;
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    /* blocked */
  }
}

// Recovery codes look like ABCD-EFGH-JKLM-NPQR. They are compared without dashes or case.
export function makeRecoveryCode(): string {
  const raw = randomToken(16).toUpperCase();
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}`;
}
const normalizeCode = (code: string) => code.replace(/[\s-]/g, '').toLowerCase();

async function loadUsers(): Promise<UserRecord[]> {
  return (await store.list('users')) as unknown as UserRecord[];
}

function accessProblem(u: UserRecord): string | null {
  if (!u.active) return 'This account has been disabled. Contact your clinic administrator.';
  if (u.expiresAt && new Date(u.expiresAt).getTime() < Date.now()) {
    return 'This demo access has expired. Contact your clinic administrator.';
  }
  return null;
}

async function resolveOrCreateSupabaseClinic(authUser: CloudAuthUserLike): Promise<{
  clinicId: string;
  userRecord: UserRecord;
}> {
  if (!supabase) throw new Error('Supabase client is not configured.');

  const { data: memberships, error: memberErr } = await supabase
    .from('clinic_members')
    .select('clinic_id, role, active')
    .eq('user_id', authUser.id)
    .eq('active', true)
    .limit(1);

  if (memberErr) {
    throw new Error(memberErr.message);
  }

  let member = (memberships?.[0] ?? null) as SupabaseMemberRow | null;

  if (!member) {
    const { data: createdClinicId, error: rpcErr } = await supabase.rpc(
      'create_clinic_with_owner',
      buildClinicBootstrapRpcParams(),
    );
    if (rpcErr || !createdClinicId) {
      throw new Error(
        rpcErr?.message ||
          'Could not initialize clinic workspace. Confirm supabase/schema.sql has been run in your Supabase SQL Editor.',
      );
    }
    member = {
      clinic_id: String(createdClinicId),
      role: 'owner',
      active: true,
    };
  }

  setActiveClinicId(member.clinic_id);
  await seedSampleData();

  return {
    clinicId: member.clinic_id,
    userRecord: buildCloudUserRecord(authUser, member),
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const authMode: 'local' | 'supabase' = isSupabaseConfigured && supabase ? 'supabase' : 'local';
  const [user, setUser] = useState<UserRecord | null>(null);
  const [clinicId, setClinicId] = useState<string | null>(null);
  const [ownerExists, setOwnerExists] = useState(authMode === 'supabase');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;

    if (authMode === 'supabase' && supabase) {
      const hydrateCloudSession = async (authUser: CloudAuthUserLike | null) => {
        if (!authUser) {
          setActiveClinicId(null);
          if (alive) {
            setClinicId(null);
            setUser(null);
          }
          return;
        }
        try {
          const resolved = await resolveOrCreateSupabaseClinic(authUser);
          if (alive) {
            setClinicId(resolved.clinicId);
            setUser(resolved.userRecord);
          }
        } catch {
          setActiveClinicId(null);
          if (alive) {
            setClinicId(null);
            setUser(null);
          }
        }
      };

      void supabase.auth
        .getSession()
        .then(async ({ data }) => {
          await hydrateCloudSession(data.session?.user ?? null);
        })
        .catch(() => {
          setActiveClinicId(null);
        })
        .finally(() => {
          if (alive) setLoading(false);
        });

      const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
        void hydrateCloudSession(session?.user ?? null);
      });

      return () => {
        alive = false;
        listener.subscription.unsubscribe();
      };
    }

    // Local browser mode
    (async () => {
      try {
        await seedSampleData();
        const users = await loadUsers();
        if (alive) setOwnerExists(users.some((u) => u.role === 'owner'));
        const sid = loadSession();
        const found = sid ? users.find((u) => u.id === sid) : undefined;
        if (found && !accessProblem(found)) {
          if (alive) setUser(found);
        } else {
          clearSession();
        }
      } catch {
        // If storage is unavailable the login page still shows, with its own error on sign-in.
      } finally {
        if (alive) setLoading(false);
      }
    })();

    return () => {
      alive = false;
    };
  }, [authMode]);

  const signIn = async (username: string, password: string) => {
    if (authMode === 'supabase' && supabase) {
      validateCloudCredentials(username, password, false);
      const { data, error } = await supabase.auth.signInWithPassword({
        email: username.trim(),
        password,
      });
      if (error || !data.user) {
        throw new Error(formatSupabaseAuthError(error?.message || 'Could not sign in.'));
      }
      const resolved = await resolveOrCreateSupabaseClinic(data.user);
      setClinicId(resolved.clinicId);
      setUser(resolved.userRecord);
      return;
    }

    const users = await loadUsers();
    const u = users.find((x) => x.username.toLowerCase() === username.trim().toLowerCase());
    if (!u) throw new Error('Wrong username or password.');
    if ((await hashPassword(password, u.salt)) !== u.passwordHash) throw new Error('Wrong username or password.');
    const problem = accessProblem(u);
    if (problem) throw new Error(problem);
    saveSession(u.id);
    setUser(u);
  };

  const signUpCloudOwner = async (name: string, email: string, password: string): Promise<CloudSignupResult> => {
    if (!supabase) throw new Error('Supabase is not configured.');
    if (!name.trim()) throw new Error('Enter your name.');
    validateCloudCredentials(email, password, true);

    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        data: { display_name: name.trim() },
        emailRedirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
      },
    });
    if (error) {
      throw new Error(formatSupabaseAuthError(error.message));
    }

    if (data.session && data.user) {
      const resolved = await resolveOrCreateSupabaseClinic(data.user);
      setClinicId(resolved.clinicId);
      setUser(resolved.userRecord);
      return { requiresEmailConfirmation: false };
    }

    return { requiresEmailConfirmation: true };
  };

  const sendCloudPasswordReset = async (email: string) => {
    if (!supabase) throw new Error('Supabase is not configured.');
    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes('@')) throw new Error('Enter your account email address.');
    const { error } = await supabase.auth.resetPasswordForEmail(trimmed, {
      redirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
    });
    if (error) throw new Error(formatSupabaseAuthError(error.message));
  };

  const setupOwner = async (name: string, username: string, password: string): Promise<SetupResult> => {
    const users = await loadUsers();
    if (users.some((u) => u.role === 'owner')) throw new Error('An owner account already exists.');
    if (!name.trim() || !username.trim()) throw new Error('Enter your name and a username.');
    if (password.length < 8) throw new Error('Use at least 8 characters for the password.');
    const salt = randomSalt();
    const recoverySalt = randomSalt();
    const recoveryCode = makeRecoveryCode();
    const row = await store.insert('users', {
      username: username.trim(),
      displayName: name.trim(),
      role: 'owner',
      passwordHash: await hashPassword(password, salt),
      salt,
      recoverySalt,
      recoveryHash: await hashPassword(normalizeCode(recoveryCode), recoverySalt),
      active: true,
      expiresAt: null,
    });
    setOwnerExists(true);
    return { row: row as unknown as UserRecord, recoveryCode };
  };

  const enterAfterSetup = (row: UserRecord) => {
    saveSession(row.id);
    setUser(row);
  };

  const resetWithRecoveryCode = async (username: string, code: string, newPassword: string) => {
    if (newPassword.length < 8) throw new Error('Use at least 8 characters for the new password.');
    const users = await loadUsers();
    const u = users.find((x) => x.role === 'owner' && x.username.toLowerCase() === username.trim().toLowerCase());
    if (!u || !u.recoveryHash || !u.recoverySalt) {
      throw new Error('That owner account has no recovery code. Staff and demo logins are reset by the admin.');
    }
    if ((await hashPassword(normalizeCode(code), u.recoverySalt)) !== u.recoveryHash) {
      throw new Error('The recovery code is wrong.');
    }
    const salt = randomSalt();
    await store.update('users', u.id, { salt, passwordHash: await hashPassword(newPassword, salt) });
  };

  const refreshUser = async () => {
    if (authMode === 'supabase' && supabase) {
      const { data } = await supabase.auth.getUser();
      if (data.user) {
        const resolved = await resolveOrCreateSupabaseClinic(data.user);
        setClinicId(resolved.clinicId);
        setUser(resolved.userRecord);
      }
      return;
    }
    const users = await loadUsers();
    setUser((prev) => (prev ? users.find((u) => u.id === prev.id) ?? prev : prev));
  };

  const signOut = () => {
    clearSession();
    setActiveClinicId(null);
    setClinicId(null);
    setUser(null);
    if (authMode === 'supabase' && supabase) {
      void supabase.auth.signOut();
    }
  };

  const resetLocalDevice = async () => {
    clearSession();
    clearLocalData();
    setActiveClinicId(null);
    setClinicId(null);
    setUser(null);
    if (authMode === 'supabase' && supabase) {
      await supabase.auth.signOut();
      return;
    }
    await seedSampleData();
    const users = await loadUsers();
    setOwnerExists(users.some((u) => u.role === 'owner'));
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        authMode,
        clinicId,
        ownerExists,
        loading,
        signIn,
        setupOwner,
        signUpCloudOwner,
        sendCloudPasswordReset,
        enterAfterSetup,
        resetWithRecoveryCode,
        signOut,
        refreshUser,
        resetLocalDevice,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
