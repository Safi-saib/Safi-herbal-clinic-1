import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRightLeft, Check, Cloud, Copy, KeyRound, Power, RefreshCw, RotateCcw, Trash2, Wifi, WifiOff } from 'lucide-react';
import { CollectionPage } from './CollectionPage';
import { BackupPage } from './BackupPage';
import { MODULES } from '../modules';
import { store } from '../lib/store';
import { useCollection } from '../lib/useCollection';
import { hashPassword, randomSalt, randomToken } from '../lib/crypto';
import { useAuth, makeRecoveryCode } from '../lib/auth';
import { dateOnly, dateTime } from '../lib/format';
import { logActivity } from '../lib/activity';
import {
  CURRENCY_META,
  DEFAULT_EXCHANGE_RATES,
  sanitizeExchangeRates,
  saveExchangeRates,
  validateExchangeRateInput,
} from '../lib/currencyRates';
import {
  OFFLINE_SYNC_EVENT,
  forceSync,
  getPendingSyncCount,
  loadSyncConfig,
  setAutoSyncOnOnline,
  type SyncConfig,
} from '../lib/offlineSync';
import { isSupabaseConfigured, supabase } from '../lib/supabaseClient';
import { Badge, Button, Card, EmptyState, PageHeader, inputCls } from '../components/ui';
import { BRAND, type SupportedCurrency } from '../config/brand';
import type { Role, UserRecord } from '../lib/types';

export function AdminPage({ section }: { section: string }) {
  if (section === 'demo') return <LoginAccessPage kind="demo" />;
  if (section === 'staff-logins') return <LoginAccessPage kind="staff" />;
  if (section === 'settings') return <SettingsPage />;
  if (section === 'backups') return <BackupPage />;
  if (section === 'account') return <AccountPage />;
  return <CollectionPage mod={MODULES.staff} />;
}

interface Issued {
  label: string;
  username: string;
  password: string;
  expires: string;
  heading: string;
}

const EXPIRY = [
  { label: '7 days', days: 7 },
  { label: '14 days', days: 14 },
  { label: '30 days', days: 30 },
  { label: '90 days', days: 90 },
  { label: 'No expiry', days: 0 },
];

function accountStatus(u: UserRecord): { label: string; tone: 'ok' | 'danger' } {
  if (!u.active) return { label: 'Disabled', tone: 'danger' };
  if (u.expiresAt && new Date(u.expiresAt).getTime() < Date.now()) return { label: 'Expired', tone: 'danger' };
  return { label: 'Active', tone: 'ok' };
}

function inviteMessage(i: Issued, link: string, kind: Role) {
  const intro =
    kind === 'demo'
      ? `Here is your demo of the ${BRAND.product} by ${BRAND.company}.`
      : `Here is your login for the ${BRAND.product} by ${BRAND.company}.`;
  const how =
    kind === 'demo'
      ? 'On the sign-in page, choose "Demo access" and enter the username and password above.'
      : 'On the sign-in page, choose "Staff & admin" and enter the username and password above.';
  return [`Hello ${i.label},`, '', intro, '', `Open: ${link}`, `Username: ${i.username}`, `Password: ${i.password}`, `Access until: ${i.expires}`, '', how].join('\n');
}

function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          window.prompt('Copy this text:', text);
        }
      }}
      className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 text-xs text-cream hover:border-gold hover:text-gold"
    >
      {done ? <Check size={14} /> : <Copy size={14} />} {done ? 'Copied' : label}
    </button>
  );
}

export function LoginAccessPage({ kind }: { kind: 'demo' | 'staff' }) {
  const { rows, loading, error, reload } = useCollection('users');
  const accounts = rows.filter((r) => (r as unknown as UserRecord).role === kind) as unknown as UserRecord[];
  const isDemo = kind === 'demo';
  const [label, setLabel] = useState('');
  const [days, setDays] = useState(isDemo ? 30 : 0);
  const [link, setLink] = useState(() => window.location.origin + window.location.pathname);
  const [issued, setIssued] = useState<Issued | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const title = isDemo ? 'Demo logins' : 'Staff logins';
  const nameLabel = isDemo ? 'Customer or company name *' : 'Staff member name *';

  const generate = async (e: FormEvent) => {
    e.preventDefault();
    if (!label.trim()) {
      setFormError(isDemo ? 'Enter the customer or company name first.' : 'Enter the staff member name first.');
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      const username = `${kind}-${randomToken(6)}`;
      const password = randomToken(12);
      const salt = randomSalt();
      const expiresAt = days ? new Date(Date.now() + days * 86400000).toISOString() : null;
      await store.insert('users', {
        username,
        displayName: label.trim(),
        label: label.trim(),
        role: kind,
        passwordHash: await hashPassword(password, salt),
        salt,
        active: true,
        expiresAt,
      });
      setIssued({
        label: label.trim(),
        username,
        password,
        expires: expiresAt ? dateOnly(expiresAt) : 'No expiry',
        heading: `${isDemo ? 'Demo' : 'Staff'} login created`,
      });
      setLabel('');
      await reload();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not create the login.');
    } finally {
      setBusy(false);
    }
  };

  const resetPassword = async (u: UserRecord) => {
    if (!window.confirm(`Create a new password for ${u.username}? The old one will stop working.`)) return;
    const password = randomToken(12);
    const salt = randomSalt();
    try {
      await store.update('users', u.id, { salt, passwordHash: await hashPassword(password, salt) });
      setIssued({
        label: u.label ?? u.displayName,
        username: u.username,
        password,
        expires: u.expiresAt ? dateOnly(u.expiresAt) : 'No expiry',
        heading: 'New password created',
      });
      await reload();
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Could not reset the password.');
    }
  };

  const toggle = async (u: UserRecord) => {
    try {
      await store.update('users', u.id, { active: !u.active });
      await reload();
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Could not update the account.');
    }
  };

  const remove = async (u: UserRecord) => {
    if (!window.confirm(`Delete the login ${u.username}?`)) return;
    try {
      await store.remove('users', u.id);
      await reload();
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Could not delete the account.');
    }
  };

  const invite = issued ? inviteMessage(issued, link, kind) : '';

  return (
    <div>
      <PageHeader
        title={title}
        subtitle={
          isDemo
            ? `Create a username and password for each prospect, then send them the invitation.`
            : 'Create a username and password for each staff member. Staff can use every clinic module.'
        }
      />

      {store.mode === 'local' && (
        <p className="mb-6 rounded-lg border border-gold/40 bg-gold/10 p-4 text-sm text-gold">
          Logins are saved only in this browser right now, so people can't sign in from their own devices yet. Connect the
          shared database (Supabase) to send logins to anyone.
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="p-5 lg:col-span-2">
          <h2 className="mb-4 font-semibold text-gold">{isDemo ? 'Create a demo login' : 'Create a staff login'}</h2>
          <form onSubmit={generate} className="space-y-4">
            <label className="block">
              <span className="mb-1 block text-xs uppercase tracking-wider text-muted">{nameLabel}</span>
              <input
                className={inputCls}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={isDemo ? 'e.g. Noor Medical Centre' : 'e.g. Dr. Sample Doctor'}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs uppercase tracking-wider text-muted">Access length</span>
              <select className={inputCls} value={days} onChange={(e) => setDays(Number(e.target.value))}>
                {EXPIRY.map((x) => (
                  <option key={x.label} value={x.days}>
                    {x.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs uppercase tracking-wider text-muted">Link to share</span>
              <input className={inputCls} value={link} onChange={(e) => setLink(e.target.value)} />
            </label>
            {formError && <p className="text-sm text-danger">{formError}</p>}
            <Button type="submit" disabled={busy} className="w-full">
              <KeyRound size={16} /> {busy ? 'Creating…' : 'Generate username and password'}
            </Button>
          </form>

          {issued && (
            <div className="mt-5 rounded-xl border border-gold/50 bg-ink/70 p-4">
              <p className="text-sm font-semibold text-gold">{issued.heading}</p>
              <p className="mt-1 text-xs text-muted">
                For {issued.label}. The password is shown only now, so copy it or send the invitation before you leave this page.
              </p>
              <div className="mt-3 space-y-2 text-sm">
                <div className="flex items-center justify-between gap-2 rounded-lg border border-line px-3 py-2">
                  <span>
                    <span className="text-muted">Username </span>
                    <span className="font-mono text-cream">{issued.username}</span>
                  </span>
                  <CopyButton text={issued.username} />
                </div>
                <div className="flex items-center justify-between gap-2 rounded-lg border border-line px-3 py-2">
                  <span>
                    <span className="text-muted">Password </span>
                    <span className="font-mono text-cream">{issued.password}</span>
                  </span>
                  <CopyButton text={issued.password} />
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <CopyButton text={invite} label="Copy invitation" />
                  <a
                    href={`mailto:?subject=${encodeURIComponent(`Your ${BRAND.product} login`)}&body=${encodeURIComponent(invite)}`}
                    className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 text-xs text-cream hover:border-gold hover:text-gold"
                  >
                    Email invitation
                  </a>
                </div>
              </div>
            </div>
          )}
        </Card>

        <Card className="overflow-hidden lg:col-span-3">
          <div className="border-b border-line px-4 py-3">
            <h2 className="font-semibold text-gold">Issued logins</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-ink/40 text-xs uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-4 py-3 font-medium">{isDemo ? 'Customer' : 'Staff member'}</th>
                  <th className="px-4 py-3 font-medium">Username</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Expires</th>
                  <th className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading && (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-muted">
                      Loading…
                    </td>
                  </tr>
                )}
                {error && (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-danger">
                      {error}
                    </td>
                  </tr>
                )}
                {!loading && !error && accounts.length === 0 && (
                  <tr>
                    <td colSpan={5}>
                      <EmptyState text={`No ${isDemo ? 'demo' : 'staff'} logins yet. Create one on the left.`} />
                    </td>
                  </tr>
                )}
                {accounts.map((u) => {
                  const s = accountStatus(u);
                  return (
                    <tr key={u.id} className="border-b border-line/60 hover:bg-gold/5">
                      <td className="px-4 py-3 text-cream">{u.label ?? u.displayName}</td>
                      <td className="px-4 py-3 font-mono text-xs text-muted">{u.username}</td>
                      <td className="px-4 py-3">
                        <Badge tone={s.tone}>{s.label}</Badge>
                      </td>
                      <td className="px-4 py-3 text-muted">{u.expiresAt ? dateOnly(u.expiresAt) : 'No expiry'}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <button onClick={() => resetPassword(u)} className="mr-3 text-muted hover:text-gold">
                          Reset password
                        </button>
                        <button onClick={() => toggle(u)} className="mr-3 inline-flex items-center gap-1 text-muted hover:text-gold">
                          <Power size={14} /> {u.active ? 'Disable' : 'Enable'}
                        </button>
                        <button onClick={() => remove(u)} className="inline-flex items-center gap-1 text-muted hover:text-danger">
                          <Trash2 size={14} /> Delete
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </div>
  );
}

export function AccountPage() {
  const { user, authMode, refreshUser } = useAuth();
  const [current, setCurrent] = useState('');
  const [username, setUsername] = useState(user?.username ?? '');
  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [newCode, setNewCode] = useState<string | null>(null);

  if (!user) return null;

  const isCloud = authMode === 'supabase';

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setMessage(null);
    const fail = (text: string) => setMessage({ ok: false, text });
    if (!displayName.trim()) return fail('Enter your name.');
    const changingPassword = next.length > 0 || confirm.length > 0;
    if (changingPassword && next.length < 8) return fail('The new password needs at least 8 characters.');
    if (changingPassword && next !== confirm) return fail('The new passwords do not match.');

    if (isCloud) {
      if (!supabase) return fail('Supabase client is not configured.');
      setBusy(true);
      try {
        const { error } = await supabase.auth.updateUser({
          data: { display_name: displayName.trim() },
          ...(changingPassword ? { password: next } : {}),
        });
        if (error) throw new Error(error.message);
        await refreshUser();
        setNext('');
        setConfirm('');
        setMessage({ ok: true, text: changingPassword ? 'Cloud account and password updated.' : 'Cloud profile updated.' });
      } catch (err) {
        fail(err instanceof Error ? err.message : 'Could not update your cloud account.');
      } finally {
        setBusy(false);
      }
      return;
    }

    if (!username.trim()) return fail('Enter a username.');
    if ((await hashPassword(current, user.salt)) !== user.passwordHash) return fail('Your current password is wrong.');

    setBusy(true);
    try {
      const taken = (await store.list('users')).some(
        (u) => u.id !== user.id && String(u.username).toLowerCase() === username.trim().toLowerCase(),
      );
      if (taken) throw new Error('That username is already used by another account.');
      const patch: Record<string, unknown> = { username: username.trim(), displayName: displayName.trim() };
      if (changingPassword) {
        const salt = randomSalt();
        patch.salt = salt;
        patch.passwordHash = await hashPassword(next, salt);
      }
      await store.update('users', user.id, patch);
      await refreshUser();
      setCurrent('');
      setNext('');
      setConfirm('');
      setMessage({ ok: true, text: changingPassword ? 'Account and password updated.' : 'Account updated.' });
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Could not save your account.');
    } finally {
      setBusy(false);
    }
  };

  const regenerateCode = async () => {
    if ((await hashPassword(current, user.salt)) !== user.passwordHash) {
      setMessage({ ok: false, text: 'Enter your current password above to get a new recovery code.' });
      return;
    }
    if (!window.confirm('Create a new recovery code? The old code will stop working.')) return;
    const code = makeRecoveryCode();
    const recoverySalt = randomSalt();
    try {
      await store.update('users', user.id, {
        recoverySalt,
        recoveryHash: await hashPassword(code.replace(/-/g, '').toLowerCase(), recoverySalt),
      });
      setNewCode(code);
      setCurrent('');
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : 'Could not create a recovery code.' });
    }
  };

  return (
    <div>
      <PageHeader
        title="My account"
        subtitle={
          isCloud
            ? 'Update your display name or set a new Supabase cloud account password.'
            : 'Change your username, name or password. Enter your current password to save.'
        }
      />
      <div className="grid max-w-3xl gap-6">
        <Card className="p-5">
          <form onSubmit={save} className="grid gap-4">
            <label className="block">
              <span className="mb-1 block text-xs uppercase tracking-wider text-muted">Your name</span>
              <input name="displayName" className={inputCls} value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs uppercase tracking-wider text-muted">{isCloud ? 'Account email' : 'Username'}</span>
              <input
                name="username"
                className={`${inputCls} ${isCloud ? 'opacity-70' : ''}`}
                value={username}
                disabled={isCloud}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete={isCloud ? 'email' : 'username'}
              />
            </label>
            <hr className="border-line" />
            {!isCloud && (
              <label className="block">
                <span className="mb-1 block text-xs uppercase tracking-wider text-muted">Current password *</span>
                <input name="current" type="password" className={inputCls} value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
              </label>
            )}
            <label className="block">
              <span className="mb-1 block text-xs uppercase tracking-wider text-muted">New password (leave blank to keep it)</span>
              <input name="next" type="password" className={inputCls} value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs uppercase tracking-wider text-muted">Confirm new password</span>
              <input name="confirm" type="password" className={inputCls} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
            </label>
            {message && <p className={`text-sm ${message.ok ? 'text-ok' : 'text-danger'}`}>{message.text}</p>}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</Button>
              {!isCloud && (
                <Button type="button" variant="ghost" onClick={regenerateCode}>
                  <RefreshCw size={14} /> New recovery code
                </Button>
              )}
            </div>
          </form>
        </Card>

        {newCode && (
          <Card className="border-gold/50 p-5">
            <p className="text-sm font-semibold text-gold">Your new recovery code</p>
            <p className="mb-3 mt-1 text-xs text-muted">Shown only now. Write it down or store it somewhere safe.</p>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gold/50 bg-ink/70 p-4">
              <span className="font-mono text-lg tracking-widest text-gold">{newCode}</span>
              <CopyButton text={newCode} />
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}

const CLINIC_FIELDS = [
  { key: 'name', label: 'Clinic name' },
  { key: 'field', label: 'Practice field' },
  { key: 'address', label: 'Address' },
  { key: 'phone', label: 'Phone' },
  { key: 'email', label: 'Email' },
  { key: 'website', label: 'Website' },
  { key: 'hours', label: 'Opening hours' },
];

export function SettingsPage() {
  const { user } = useAuth();
  const { rows, loading, reload } = useCollection('settings');
  const saved = rows.find((r) => r.id === 'clinic');
  const savedRatesRow = rows.find((r) => r.id === 'exchange_rates');
  const savedRates = sanitizeExchangeRates(savedRatesRow as Record<string, unknown> | undefined);

  const [form, setForm] = useState<Record<string, string> | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [rateDraft, setRateDraft] = useState<Record<SupportedCurrency, string> | null>(null);
  const [rateMsg, setRateMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [savingRates, setSavingRates] = useState(false);

  const [syncCfg, setSyncCfg] = useState<SyncConfig>(() => loadSyncConfig());
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [syncingNow, setSyncingNow] = useState(false);
  const [syncNotice, setSyncNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const refreshSyncState = () => {
      setSyncCfg(loadSyncConfig());
      void getPendingSyncCount()
        .then(setPendingSyncCount)
        .catch(() => {});
    };
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    refreshSyncState();
    window.addEventListener(OFFLINE_SYNC_EVENT, refreshSyncState);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener(OFFLINE_SYNC_EVENT, refreshSyncState);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const current = form ?? Object.fromEntries(CLINIC_FIELDS.map((f) => [f.key, String(saved?.[f.key] ?? '')]));
  const currentRates: Record<SupportedCurrency, string> = rateDraft ?? {
    AFN: '1',
    USD: String(savedRates.USD),
    PKR: String(savedRates.PKR),
    IRT: String(savedRates.IRT),
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await store.put('settings', 'clinic', current);
      await logActivity(user?.displayName || 'Admin', 'Updated', 'Clinic settings', current.name || 'Clinic profile');
      setMessage('Clinic settings saved.');
      setForm(null);
      await reload();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not save settings.');
    }
  };

  const handleSaveRates = async (e: FormEvent) => {
    e.preventDefault();
    setRateMsg(null);
    const check = validateExchangeRateInput(currentRates);
    if (!check.ok || !check.rates) {
      setRateMsg({ ok: false, text: check.error || 'Invalid exchange rates.' });
      return;
    }
    setSavingRates(true);
    try {
      const persisted = await saveExchangeRates(store, check.rates);
      await logActivity(
        user?.displayName || 'Admin',
        'Updated',
        'Exchange rates',
        `1 USD=${persisted.USD} AFN, 1 PKR=${persisted.PKR} AFN, 1 IRT=${persisted.IRT} AFN`,
      );
      setRateDraft(null);
      setRateMsg({ ok: true, text: 'Exchange rates saved. Multi-currency Qarz totals now normalize to AFN using these rates.' });
      await reload();
    } catch (err) {
      setRateMsg({ ok: false, text: err instanceof Error ? err.message : 'Could not save exchange rates.' });
    } finally {
      setSavingRates(false);
    }
  };

  const handleResetRates = async () => {
    setRateMsg(null);
    setSavingRates(true);
    try {
      await saveExchangeRates(store, DEFAULT_EXCHANGE_RATES);
      await logActivity(user?.displayName || 'Admin', 'Reset', 'Exchange rates', 'Restored default AFN conversion rates');
      setRateDraft(null);
      setRateMsg({ ok: true, text: 'Exchange rates restored to default values.' });
      await reload();
    } finally {
      setSavingRates(false);
    }
  };

  const handleToggleAutoSync = async () => {
    const nextEnabled = !syncCfg.autoSyncOnOnline;
    const updated = setAutoSyncOnOnline(nextEnabled);
    setSyncCfg(updated);
    setSyncNotice({
      ok: true,
      text: nextEnabled
        ? 'Auto-Sync on Online enabled. Queued offline records will sync automatically when connectivity returns.'
        : 'Auto-Sync on Online disabled. Offline records will stay queued until you trigger a forced sync.',
    });
    await logActivity(
      user?.displayName || 'Admin',
      'Updated',
      'Background sync',
      `Auto-Sync on Online: ${nextEnabled ? 'Enabled' : 'Disabled'}`,
    );
  };

  const handleForceSync = async () => {
    setSyncNotice(null);
    setSyncingNow(true);
    try {
      const result = await forceSync();
      setSyncCfg(loadSyncConfig());
      setPendingSyncCount(result.remaining);
      const ok = result.skippedReason !== 'error' && result.skippedReason !== 'offline';
      const summaryText = result.message || 'Forced sync completed.';
      setSyncNotice({ ok, text: summaryText });
      await logActivity(user?.displayName || 'Admin', 'Triggered', 'Forced sync', summaryText);
    } catch (err) {
      setSyncNotice({ ok: false, text: err instanceof Error ? err.message : 'Forced sync failed.' });
    } finally {
      setSyncingNow(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Clinic settings" subtitle="Configure printed receipt details, multi-currency exchange rates, and background sync." />
      <Card className="max-w-2xl p-5">
        <h2 className="mb-4 text-base font-semibold text-gold">Clinic profile</h2>
        {loading ? (
          <p className="text-muted">Loading…</p>
        ) : (
          <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
            {CLINIC_FIELDS.map((f) => (
              <label key={f.key} className={`block ${f.key === 'address' || f.key === 'field' ? 'sm:col-span-2' : ''}`}>
                <span className="mb-1 block text-xs uppercase tracking-wider text-muted">{f.label}</span>
                <input className={inputCls} value={current[f.key] ?? ''} onChange={(e) => setForm({ ...current, [f.key]: e.target.value })} />
              </label>
            ))}
            {message && <p className="text-sm text-gold sm:col-span-2">{message}</p>}
            <div className="sm:col-span-2">
              <Button type="submit">Save settings</Button>
            </div>
          </form>
        )}
      </Card>

      <Card className="max-w-2xl p-5">
        <div className="mb-4 flex items-center gap-2">
          <ArrowRightLeft size={18} className="text-gold" />
          <div>
            <h2 className="text-base font-semibold text-gold">Currency exchange rates (normalized to AFN)</h2>
            <p className="text-xs text-muted">
              Set the value of 1 unit of each supported currency in AFN. Qarz Ledger summary totals use these rates for unified reporting.
            </p>
          </div>
        </div>
        {loading ? (
          <p className="text-muted">Loading…</p>
        ) : (
          <form onSubmit={handleSaveRates} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              {(['USD', 'PKR', 'IRT'] as const).map((code) => {
                const numericVal = Number(currentRates[code]);
                const units = CURRENCY_META[code].exampleUnits;
                const preview =
                  Number.isFinite(numericVal) && numericVal > 0
                    ? `${units.toLocaleString('en-US')} ${code} = ${(units * numericVal).toLocaleString('en-US', { maximumFractionDigits: 2 })} AFN`
                    : 'Enter a positive rate';
                return (
                  <label key={code} className="block">
                    <span className="mb-1 block text-xs font-medium text-muted">
                      1 {code} in AFN · {CURRENCY_META[code].label}
                    </span>
                    <input
                      type="number"
                      step="any"
                      min="0.000001"
                      aria-label={`${code} to AFN exchange rate`}
                      className={`${inputCls} font-mono tabular-nums`}
                      value={currentRates[code]}
                      onChange={(e) => setRateDraft({ ...currentRates, [code]: e.target.value })}
                    />
                    <span className="mt-1 block font-mono text-[11px] tabular-nums text-muted">{preview}</span>
                  </label>
                );
              })}
            </div>

            {rateMsg && (
              <p role="status" className={`text-sm ${rateMsg.ok ? 'text-ok' : 'text-danger'}`}>
                {rateMsg.text}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button type="submit" disabled={savingRates}>
                {savingRates ? 'Saving…' : 'Save exchange rates'}
              </Button>
              <Button type="button" variant="ghost" disabled={savingRates} onClick={handleResetRates}>
                <RotateCcw size={14} /> Reset defaults
              </Button>
            </div>
          </form>
        )}
      </Card>

      <Card className="max-w-2xl p-5">
        <div className="mb-4 flex items-center gap-2">
          <Cloud size={18} className="text-gold" />
          <div>
            <h2 className="text-base font-semibold text-gold">Background sync engine</h2>
            <p className="text-xs text-muted">
              Control automatic cloud synchronization for offline IndexedDB records and manually force a sync pass anytime.
            </p>
          </div>
        </div>

        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
            <span className={`inline-flex items-center gap-1.5 font-medium ${isOnline ? 'text-ok' : 'text-danger'}`}>
              {isOnline ? <Wifi size={14} /> : <WifiOff size={14} />}
              {isOnline ? 'Online' : 'Offline'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              Pending queue: <strong className="text-cream">{pendingSyncCount}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>{isSupabaseConfigured ? 'Supabase connected' : 'Local browser mode'}</span>
          </div>

          <div className="flex items-center justify-between gap-4 border-y border-line py-3.5">
            <div>
              <p className="text-sm font-medium text-cream">Auto-Sync on Online</p>
              <p className="mt-0.5 text-xs text-muted">
                Automatically push queued offline patients, Qarz entries, and medicine records whenever the browser reconnects.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-label="Auto-Sync on Online"
              aria-checked={syncCfg.autoSyncOnOnline}
              onClick={() => void handleToggleAutoSync()}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition ${
                syncCfg.autoSyncOnOnline ? 'border-gold bg-gold/30' : 'border-line bg-ink/80'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 rounded-full transition-transform ${
                  syncCfg.autoSyncOnOnline ? 'translate-x-5.5 bg-gold' : 'translate-x-1 bg-muted'
                }`}
              />
            </button>
          </div>

          {syncCfg.lastForcedSyncAt && (
            <p className="font-mono text-xs tabular-nums text-muted">
              Last forced sync: <span className="text-cream">{dateTime(syncCfg.lastForcedSyncAt)}</span>
            </p>
          )}

          {syncNotice && (
            <p role="status" className={`text-sm ${syncNotice.ok ? 'text-ok' : 'text-danger'}`}>
              {syncNotice.text}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button type="button" disabled={syncingNow} onClick={() => void handleForceSync()}>
              <RefreshCw size={15} className={syncingNow ? 'animate-spin' : ''} />
              {syncingNow ? 'Syncing…' : 'Force Sync Now'}
            </Button>
            <span className="text-xs text-muted">
              Status: {syncCfg.autoSyncOnOnline ? 'Automatic on reconnect' : 'Manual only'}
            </span>
          </div>
        </div>
      </Card>
    </div>
  );
}
