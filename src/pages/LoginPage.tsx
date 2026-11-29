import { useState, type FormEvent, type ReactNode } from 'react';
import { AlertTriangle, Check, Cloud, Copy, KeyRound, MailCheck, ShieldCheck, UserPlus } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { BRAND, CLINIC_PROFILE } from '../config/brand';
import { store } from '../lib/store';
import { Button, Modal, inputCls } from '../components/ui';
import type { UserRecord } from '../lib/types';

type Mode = 'signin' | 'recovery';
type CloudMode = 'signin' | 'signup' | 'reset';

export function LoginPage() {
  const {
    authMode,
    ownerExists,
    signIn,
    setupOwner,
    signUpCloudOwner,
    sendCloudPasswordReset,
    enterAfterSetup,
    resetWithRecoveryCode,
    resetLocalDevice,
  } = useAuth();
  const [mode, setMode] = useState<Mode>('signin');
  const [cloudMode, setCloudMode] = useState<CloudMode>('signin');
  const [tab, setTab] = useState<'staff' | 'demo'>('staff');
  const [pending, setPending] = useState<{ row: UserRecord; recoveryCode: string } | null>(null);
  const [awaitingEmail, setAwaitingEmail] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  const submitSetup = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      if (password !== confirm) throw new Error('The two passwords do not match.');
      setPending(await setupOwner(name, username, password));
    });
  };

  const submitSignIn = (e: FormEvent) => {
    e.preventDefault();
    run(() => signIn(username, password));
  };

  const submitCloudSignUp = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      if (password !== confirm) throw new Error('The two passwords do not match.');
      const res = await signUpCloudOwner(name, username, password);
      if (res.requiresEmailConfirmation) {
        setAwaitingEmail(username.trim());
        setPassword('');
        setConfirm('');
      }
    });
  };

  const submitCloudReset = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      await sendCloudPasswordReset(username);
      setCloudMode('signin');
      setPassword('');
      setNotice('Password reset link sent. Check your inbox and follow the link to set a new password.');
    });
  };

  const submitRecovery = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      if (password !== confirm) throw new Error('The two passwords do not match.');
      await resetWithRecoveryCode(username, code, password);
      setMode('signin');
      setPassword('');
      setConfirm('');
      setCode('');
      setNotice('Password reset. Sign in with your new password.');
    });
  };

  const handleResetDevice = () => {
    run(async () => {
      await resetLocalDevice();
      setConfirmReset(false);
      setMode('signin');
      setCloudMode('signin');
      setAwaitingEmail(null);
      setTab('staff');
      setPending(null);
      setName('');
      setUsername('');
      setPassword('');
      setConfirm('');
      setCode('');
      setCopied(false);
      setNotice(
        store.mode === 'local'
          ? 'Device data cleared. Create a new admin account below.'
          : 'Local browser session cleared. Shared cloud records remain intact.',
      );
    });
  };

  const shell = (children: ReactNode) => (
    <div className="grid min-h-screen lg:grid-cols-2">
      <section className="relative hidden overflow-hidden border-r border-gold/20 bg-linear-to-br from-black via-forest to-forest-2 p-12 lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full border border-gold/20" />
        <div>
          <div className="grid h-14 w-14 place-items-center rounded-2xl bg-linear-to-b from-gold-2 to-gold text-2xl font-bold text-ink">S</div>
          <p className="mt-6 text-xs uppercase tracking-[0.26em] text-gold">{CLINIC_PROFILE.location}</p>
          <h1 className="mt-2 text-4xl font-semibold leading-tight text-cream">{BRAND.company}</h1>
          <p className="mt-2 text-sm font-medium text-gold/90">{CLINIC_PROFILE.field}</p>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-muted">{CLINIC_PROFILE.overview}</p>

          <div dir="rtl" className="mt-6 max-w-md border-y border-gold/20 py-4 text-right">
            <p className="text-lg font-medium leading-relaxed text-gold">{CLINIC_PROFILE.faithMotto.arabic}</p>
            <p className="mt-1 text-sm text-cream/85">{CLINIC_PROFILE.faithMotto.pashto}</p>
          </div>
        </div>

        <div className="space-y-5">
          <ul className="space-y-2.5 text-sm text-cream/85">
            {[
              'Patient records, visits, and traditional clinical documentation',
              'Herbal & Unani pharmacy dispensing, stock & expiry alerts',
              'Multi-currency Qarz ledger, 80mm thermal receipts & accounting',
              'Individual staff logins, role control & complete audit log',
            ].map((t) => (
              <li key={t} className="flex items-center gap-3">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-gold" />
                {t}
              </li>
            ))}
          </ul>

          <div className="border-t border-gold/15 pt-4 text-xs text-muted">
            <p className="font-mono tabular-nums text-cream/80">
              {CLINIC_PROFILE.phone} · {CLINIC_PROFILE.email} · {CLINIC_PROFILE.website}
            </p>
            <p className="mt-1.5 text-xs font-medium tracking-wider text-gold">
              Presented by SYSTECH · SAFI SYSTEMS
            </p>
          </div>
        </div>
      </section>
      <section className="flex flex-col items-center justify-center p-6">
        <div className="mb-6 text-center lg:hidden">
          <p className="text-[11px] font-medium uppercase tracking-[0.22em] text-gold">
            Presented by SYSTECH · SAFI SYSTEMS
          </p>
          <p className="mt-1.5 text-xl font-semibold text-cream">{BRAND.company}</p>
          <p className="mt-0.5 text-xs text-muted">{CLINIC_PROFILE.field} · {CLINIC_PROFILE.location}</p>
        </div>
        <div className="w-full max-w-md">{children}</div>
        <p className="mt-6 text-center text-xs text-muted">
          Presented by <span className="font-medium text-gold">SYSTECH</span> · SAFI SYSTEMS
        </p>
      </section>
    </div>
  );

  // Supabase Cloud Auth flow (active whenever VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY are configured).
  if (authMode === 'supabase') {
    if (awaitingEmail) {
      return shell(
        <div className="rounded-2xl border border-gold/40 bg-forest p-6 shadow-2xl">
          <MailCheck className="mb-3 text-gold" />
          <h2 className="text-xl font-semibold text-cream">Confirm your email</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            We sent a confirmation link to <span className="font-mono text-cream">{awaitingEmail}</span>. Open the link in your inbox, then return here to sign in and initialize your clinic workspace.
          </p>
          <div className="mt-5">
            <Button
              type="button"
              className="w-full"
              onClick={() => {
                setAwaitingEmail(null);
                setCloudMode('signin');
                setNotice('Email confirmed? Sign in with your email and password below.');
              }}
            >
              Back to sign in
            </Button>
          </div>
        </div>,
      );
    }

    if (cloudMode === 'reset') {
      return shell(
        <div className="rounded-2xl border border-gold/40 bg-forest p-6 shadow-2xl">
          <KeyRound className="mb-3 text-gold" />
          <h2 className="text-xl font-semibold text-cream">Reset your password</h2>
          <p className="mb-5 mt-1 text-sm text-muted">
            Enter your account email and Supabase will send you a secure password reset link.
          </p>
          <form onSubmit={submitCloudReset} className="space-y-4">
            <Field label="Email address" value={username} onChange={setUsername} type="email" />
            {error && <p className="text-sm text-danger">{error}</p>}
            <Button type="submit" disabled={busy} className="w-full">
              {busy ? 'Sending…' : 'Send reset link'}
            </Button>
            <button
              type="button"
              onClick={() => {
                setCloudMode('signin');
                setError(null);
              }}
              className="w-full text-sm text-muted hover:text-gold"
            >
              Back to sign in
            </button>
          </form>
        </div>,
      );
    }

    return shell(
      <div className="rounded-2xl border border-gold/40 bg-forest p-6 shadow-2xl">
        <div className="mb-4 flex items-center gap-2 text-xs text-gold">
          <Cloud size={14} />
          <span>Cloud database connected</span>
        </div>
        <div className="mb-5 grid grid-cols-2 rounded-lg border border-line p-1">
          {([
            { id: 'signin', label: 'Sign in' },
            { id: 'signup', label: 'Create account' },
          ] as const).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setCloudMode(t.id);
                setError(null);
                setNotice(null);
              }}
              className={`rounded-md py-2 text-sm font-medium transition ${
                cloudMode === t.id ? 'bg-linear-to-b from-gold-2 to-gold text-ink' : 'text-muted hover:text-cream'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {cloudMode === 'signup' ? (
          <>
            <h2 className="text-xl font-semibold text-cream">Create clinic admin account</h2>
            <p className="mb-5 mt-1 text-sm text-muted">
              Register with your email and password to create your cloud clinic workspace on Supabase.
            </p>
            <form onSubmit={submitCloudSignUp} className="space-y-4">
              <Field label="Your full name" value={name} onChange={setName} />
              <Field label="Email address" value={username} onChange={setUsername} type="email" />
              <Field label="Password (8+ characters)" value={password} onChange={setPassword} type="password" />
              <Field label="Confirm password" value={confirm} onChange={setConfirm} type="password" />
              {notice && <p className="text-sm text-ok">{notice}</p>}
              {error && <p className="text-sm text-danger">{error}</p>}
              <Button type="submit" disabled={busy} className="w-full">
                <UserPlus size={16} /> {busy ? 'Creating…' : 'Create clinic account'}
              </Button>
            </form>
          </>
        ) : (
          <>
            <h2 className="text-xl font-semibold text-cream">Sign in to your clinic</h2>
            <p className="mb-5 mt-1 text-sm text-muted">
              Enter your registered email and password to access shared clinic records across devices.
            </p>
            <form onSubmit={submitSignIn} className="space-y-4">
              <Field label="Email address" value={username} onChange={setUsername} type="email" />
              <Field label="Password" value={password} onChange={setPassword} type="password" />
              {notice && <p className="text-sm text-ok">{notice}</p>}
              {error && <p className="text-sm text-danger">{error}</p>}
              <Button type="submit" disabled={busy} className="w-full">
                <KeyRound size={16} /> {busy ? 'Signing in…' : 'Sign in'}
              </Button>
            </form>
            <button
              type="button"
              onClick={() => {
                setCloudMode('reset');
                setError(null);
                setNotice(null);
                setPassword('');
              }}
              className="mt-4 w-full text-sm text-muted hover:text-gold"
            >
              Forgot password?
            </button>
          </>
        )}
      </div>,
    );
  }

  // Step shown once after the admin account is created (local browser mode).
  if (pending) {
    return shell(
      <div className="rounded-2xl border border-gold/40 bg-forest p-6 shadow-2xl">
        <ShieldCheck className="mb-3 text-gold" />
        <h2 className="text-xl font-semibold text-cream">Save your recovery code</h2>
        <p className="mb-4 mt-1 text-sm text-muted">
          If you forget your password, this code lets you set a new one. It is shown only now. Write it down or store it somewhere safe.
        </p>
        <div className="rounded-lg border border-gold/50 bg-ink/70 p-4 text-center font-mono text-xl tracking-widest text-gold">
          {pending.recoveryCode}
        </div>
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(pending.recoveryCode);
              setCopied(true);
            } catch {
              setCopied(false);
            }
          }}
          className="mt-3 inline-flex items-center gap-1 text-sm text-muted hover:text-gold"
        >
          {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy code'}
        </button>
        <div className="mt-5">
          <Button className="w-full" onClick={() => enterAfterSetup(pending.row)}>
            I've saved it, continue
          </Button>
        </div>
      </div>,
    );
  }

  // First run: create the admin account (local browser mode).
  if (!ownerExists) {
    return shell(
      <div className="rounded-2xl border border-gold/40 bg-forest p-6 shadow-2xl">
        <ShieldCheck className="mb-3 text-gold" />
        <h2 className="text-xl font-semibold text-cream">Create the admin account</h2>
        <p className="mb-5 mt-1 text-sm text-muted">This first account controls the system. It can create staff and demo logins.</p>
        <form onSubmit={submitSetup} className="space-y-4">
          <Field label="Your name" value={name} onChange={setName} />
          <Field label="Username" value={username} onChange={setUsername} />
          <Field label="Password (8+ characters)" value={password} onChange={setPassword} type="password" />
          <Field label="Confirm password" value={confirm} onChange={setConfirm} type="password" />
          {notice && <p className="text-sm text-ok">{notice}</p>}
          {error && <p className="text-sm text-danger">{error}</p>}
          <Button type="submit" disabled={busy} className="w-full">
            {busy ? 'Creating…' : 'Create admin account'}
          </Button>
        </form>
      </div>,
    );
  }

  // Forgot password (local browser mode).
  if (mode === 'recovery') {
    return shell(
      <div className="rounded-2xl border border-gold/40 bg-forest p-6 shadow-2xl">
        <KeyRound className="mb-3 text-gold" />
        <h2 className="text-xl font-semibold text-cream">Reset your admin password</h2>
        <p className="mb-5 mt-1 text-sm text-muted">Enter your username and the recovery code you saved when you created the admin account.</p>
        <form onSubmit={submitRecovery} className="space-y-4">
          <Field label="Username" value={username} onChange={setUsername} />
          <Field label="Recovery code" value={code} onChange={setCode} />
          <Field label="New password (8+ characters)" value={password} onChange={setPassword} type="password" />
          <Field label="Confirm new password" value={confirm} onChange={setConfirm} type="password" />
          {error && <p className="text-sm text-danger">{error}</p>}
          <Button type="submit" disabled={busy} className="w-full">
            {busy ? 'Resetting…' : 'Set new password'}
          </Button>
          <button type="button" onClick={() => { setMode('signin'); setError(null); }} className="w-full text-sm text-muted hover:text-gold">
            Back to sign in
          </button>
        </form>
      </div>,
    );
  }

  // Sign in (local browser mode).
  return shell(
    <div className="rounded-2xl border border-gold/40 bg-forest p-6 shadow-2xl">
      <div className="mb-5 grid grid-cols-2 rounded-lg border border-line p-1">
        {(['staff', 'demo'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => {
              setTab(t);
              setError(null);
              setNotice(null);
            }}
            className={`rounded-md py-2 text-sm font-medium transition ${
              tab === t ? 'bg-linear-to-b from-gold-2 to-gold text-ink' : 'text-muted hover:text-cream'
            }`}
          >
            {t === 'staff' ? 'Staff & admin' : 'Demo access'}
          </button>
        ))}
      </div>
      <h2 className="text-xl font-semibold text-cream">{tab === 'staff' ? 'Sign in' : 'Open your demo'}</h2>
      <p className="mb-5 mt-1 text-sm text-muted">
        {tab === 'staff'
          ? 'Enter the username and password your admin gave you.'
          : 'Enter the demo username and password from your invitation. Demo access ends on the date it was issued for.'}
      </p>
      <form onSubmit={submitSignIn} className="space-y-4">
        <Field label="Username" value={username} onChange={setUsername} />
        <Field label="Password" value={password} onChange={setPassword} type="password" />
        {notice && <p className="text-sm text-ok">{notice}</p>}
        {error && <p className="text-sm text-danger">{error}</p>}
        <Button type="submit" disabled={busy} className="w-full">
          <KeyRound size={16} /> {busy ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
      <button
        type="button"
        onClick={() => {
          setMode('recovery');
          setError(null);
          setNotice(null);
          setPassword('');
          setConfirm('');
        }}
        className="mt-4 w-full text-sm text-muted hover:text-gold"
      >
        Forgot password?
      </button>
      <button
        type="button"
        onClick={() => {
          setError(null);
          setConfirmReset(true);
        }}
        className="mt-2 w-full text-xs text-muted hover:text-danger"
      >
        Start over on this device
      </button>
      {confirmReset && (
        <Modal
          title="Start over on this device?"
          onClose={() => {
            if (!busy) setConfirmReset(false);
          }}
        >
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-danger/40 bg-danger/10 p-3.5 text-sm text-cream">
              <AlertTriangle size={18} className="mt-0.5 shrink-0 text-danger" />
              <p>
                {store.mode === 'local'
                  ? 'This will permanently delete all accounts, patients, appointments, inventory, financial records, and settings saved in this browser, and return to first-time admin setup. This cannot be undone.'
                  : 'This app is connected to a shared cloud database. Starting over clears only data and sessions saved in this browser; shared database records will remain intact.'}
              </p>
            </div>
            {error && <p className="text-sm text-danger">{error}</p>}
            <div className="flex items-center justify-end gap-2 pt-1">
              <Button type="button" variant="ghost" disabled={busy} onClick={() => setConfirmReset(false)}>
                Cancel
              </Button>
              <Button type="button" variant="danger" disabled={busy} onClick={handleResetDevice}>
                {busy ? 'Erasing…' : 'Erase & start over'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>,
  );
}

function Field({ label, value, onChange, type = 'text' }: { label: string; value: string; onChange: (v: string) => void; type?: string }) {
  const autoComplete = type === 'password' ? 'current-password' : type === 'email' ? 'email' : 'username';
  return (
    <label className="block">
      <span className="mb-1 block text-xs uppercase tracking-wider text-muted">{label}</span>
      <input className={inputCls} type={type} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} />
    </label>
  );
}
