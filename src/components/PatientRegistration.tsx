import { useEffect, useState, type FormEvent } from 'react';
import { RefreshCw, Save, User, Wallet, Wifi, WifiOff } from 'lucide-react';
import {
  OFFLINE_SYNC_EVENT,
  attemptSync,
  db,
  forceSync,
  getPendingSyncCount,
  loadSyncConfig,
  savePatientOffline,
  saveQarzTransactionOffline,
  shouldRunAutoSync,
  type OfflinePatient,
} from '../lib/offlineSync';
import { isSupabaseConfigured } from '../lib/supabaseClient';
import { BRAND, getTagline, type Language } from '../config/brand';
import { Button, Card, inputCls } from './ui';

const I18N: Record<
  Language,
  {
    kicker: string;
    title: string;
    subtitle: string;
    name: string;
    phone: string;
    address: string;
    initialQarz: string;
    save: string;
    saving: string;
    savedLocal: string;
    savedCloud: string;
    syncing: string;
    online: string;
    offline: string;
    pendingSync: string;
    syncNow: string;
    localOnlyHint: string;
    recentTitle: string;
    recentEmpty: string;
    syncedLabel: string;
    queuedLabel: string;
    saveError: string;
  }
> = {
  en: {
    kicker: 'Offline-first intake',
    title: 'New Patient Registration',
    subtitle: 'Register walk-in patients and initial credit (Qarz) even without internet. Records queue automatically in IndexedDB.',
    name: 'Full Name',
    phone: 'Phone Number',
    address: 'Address',
    initialQarz: 'Initial Credit (Qarz)',
    save: 'Save Record',
    saving: 'Saving…',
    savedLocal: 'Saved locally in IndexedDB (queued for cloud sync)',
    savedCloud: 'Saved and synced to cloud',
    syncing: 'Syncing queued records…',
    online: 'Online',
    offline: 'Offline Mode',
    pendingSync: 'Pending sync',
    syncNow: 'Sync queue',
    localOnlyHint: 'Local browser mode (add Supabase keys in .env to enable cloud sync)',
    recentTitle: 'Recently Registered (SystechClinicDB)',
    recentEmpty: 'No offline registrations yet. Submit the form to save your first patient locally.',
    syncedLabel: 'Synced',
    queuedLabel: 'Local queue',
    saveError: 'Could not save patient record. Please try again.',
  },
  ps: {
    kicker: 'آفلاین ثبتول',
    title: 'د ناروغ نوې ثبتونه',
    subtitle: 'ناروغان او لومړنی قرض حتی د انټرنیټ پرته ثبت کړئ. معلومات په اتوماتیک ډول په سیمه ایز ډیټابیس کې خوندي کیږي.',
    name: 'بشپړ نوم',
    phone: 'د تلیفون شمیره',
    address: 'پته',
    initialQarz: 'لومړنی قرض',
    save: 'ثبت کول',
    saving: 'ثبت کیږي…',
    savedLocal: 'په سیمه ایز ډول ثبت شو (آفلاین)',
    savedCloud: 'په کلاوډ کې ثبت او همغږی شو',
    syncing: 'همغږی کیږي…',
    online: 'آنلاین',
    offline: 'آفلاین حالت',
    pendingSync: 'په کتار کې',
    syncNow: 'همغږي کول',
    localOnlyHint: 'سیمه ایز حالت (د کلاوډ لپاره په .env کې د Supabase کیلي اضافه کړئ)',
    recentTitle: 'تازه ثبت شوي ناروغان (SystechClinicDB)',
    recentEmpty: 'تر اوسه هیڅ ناروغ نه دی ثبت شوی.',
    syncedLabel: 'همغږی شوی',
    queuedLabel: 'سیمه ایز کتار',
    saveError: 'د ناروغ ثبتولو کې ستونزه راغله. مهرباني وکړئ بیا هڅه وکړئ.',
  },
  fa: {
    kicker: 'ثبت آفلاین بیمار',
    title: 'ثبت نام بیمار جدید',
    subtitle: 'بیماران جدید و قرضه اولیه را حتی بدون اینترنت ثبت کنید. اطلاعات به صورت خودکار در پایگاه داده محلی ذخیره می‌شوند.',
    name: 'نام کامل',
    phone: 'شماره تلفن',
    address: 'آدرس',
    initialQarz: 'قرضه اولیه',
    save: 'ذخیره رکورد',
    saving: 'در حال ذخیره…',
    savedLocal: 'به صورت محلی ذخیره شد (آفلاین)',
    savedCloud: 'در فضای ابری ذخیره و همگام‌سازی شد',
    syncing: 'در حال همگام‌سازی…',
    online: 'آنلاین',
    offline: 'حالت آفلاین',
    pendingSync: 'در صف همگام‌سازی',
    syncNow: 'همگام‌سازی',
    localOnlyHint: 'حالت محلی (برای همگام‌سازی ابری کلیدهای Supabase را در .env وارد کنید)',
    recentTitle: 'بیماران ثبت‌شده اخیر (SystechClinicDB)',
    recentEmpty: 'هنوز هیچ بیماری ثبت نشده است.',
    syncedLabel: 'همگام‌شده',
    queuedLabel: 'صف محلی',
    saveError: 'خطا در ذخیره اطلاعات بیمار. لطفاً دوباره تلاش کنید.',
  },
};

export default function PatientRegistration({ lang = 'en' }: { lang?: Language }) {
  const t = I18N[lang];
  const isRTL = lang === 'ps' || lang === 'fa';

  const [formData, setFormData] = useState({
    name: '',
    phone: '',
    address: '',
    initialQarz: 0,
  });

  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved-local' | 'saved-cloud' | 'syncing'>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingCount, setPendingCount] = useState(0);
  const [recentPatients, setRecentPatients] = useState<OfflinePatient[]>([]);

  const loadLocalState = async () => {
    try {
      const [rows, count] = await Promise.all([
        db.patients.reverse().limit(8).toArray(),
        getPendingSyncCount(),
      ]);
      setRecentPatients(rows);
      setPendingCount(count);
    } catch {
      // Ignore transient IndexedDB read issues
    }
  };

  useEffect(() => {
    void loadLocalState();

    const handleOnline = () => {
      setIsOnline(true);
      if (shouldRunAutoSync(loadSyncConfig())) {
        setStatus('syncing');
        void attemptSync().then((res) => {
          setStatus(res.processed > 0 ? 'saved-cloud' : 'idle');
          void loadLocalState();
        });
      }
    };
    const handleOffline = () => setIsOnline(false);
    const handleSyncChanged = () => void loadLocalState();

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener(OFFLINE_SYNC_EVENT, handleSyncChanged);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener(OFFLINE_SYNC_EVENT, handleSyncChanged);
    };
  }, []);

  const handleManualSync = async () => {
    setErrorMsg(null);
    setStatus('syncing');
    const res = await forceSync();
    await loadLocalState();
    if (res.processed > 0) setStatus('saved-cloud');
    else setStatus('idle');
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim()) return;
    setErrorMsg(null);
    setStatus('saving');

    try {
      const savedPatient = await savePatientOffline({
        name: formData.name.trim(),
        phone: formData.phone.trim(),
        address: formData.address.trim(),
        clinic_id: 'default-clinic-id',
        created_at: new Date().toISOString(),
      });

      if (formData.initialQarz > 0) {
        await saveQarzTransactionOffline({
          clinic_id: 'default-clinic-id',
          entity_type: 'patient',
          entity_id: savedPatient.client_id,
          entity_name: savedPatient.name,
          transaction_type: 'debit',
          amount: formData.initialQarz,
          currency: BRAND.currency,
          description: 'Initial registration credit (Qarz)',
        });
      }

      await loadLocalState();
      setStatus(isOnline && isSupabaseConfigured ? 'saved-cloud' : 'saved-local');
      setFormData({ name: '', phone: '', address: '', initialQarz: 0 });
    } catch {
      setStatus('idle');
      setErrorMsg(t.saveError);
    }
  };

  return (
    <div dir={isRTL ? 'rtl' : 'ltr'} className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium tracking-wider text-gold">{t.kicker}</p>
          <h1 className="mt-1 flex items-center gap-2.5 text-2xl font-semibold text-cream">
            <User className="h-6 w-6 text-gold" />
            {t.title}
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">{t.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className={`inline-flex items-center gap-1.5 font-medium ${isOnline ? 'text-ok' : 'text-danger'}`}>
            {isOnline ? <Wifi className="h-4 w-4" /> : <WifiOff className="h-4 w-4" />}
            {isOnline ? t.online : t.offline}
          </span>
          <span className="text-line" aria-hidden="true">·</span>
          <span className="font-mono text-xs tabular-nums text-muted">
            {t.pendingSync}: <strong className="text-cream">{pendingCount}</strong>
          </span>
          {pendingCount > 0 && isOnline && (
            <Button type="button" variant="ghost" onClick={handleManualSync} disabled={status === 'syncing'}>
              <RefreshCw className={`h-3.5 w-3.5 ${status === 'syncing' ? 'animate-spin' : ''}`} />
              {t.syncNow}
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="p-6 lg:col-span-7">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted">
                {t.name} <span className="text-danger">*</span>
              </label>
              <input
                type="text"
                required
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                className={inputCls}
                placeholder={lang === 'en' ? 'e.g. Ahmad Shah' : lang === 'ps' ? 'لکه: احمد شاه' : 'مثلاً: احمد شاه'}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-muted">{t.phone}</label>
                <input
                  type="tel"
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  className={`${inputCls} font-mono tabular-nums`}
                  placeholder="0700 000 000"
                />
              </div>
              <div>
                <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted">
                  <Wallet className="h-3.5 w-3.5 text-gold" />
                  {t.initialQarz} ({BRAND.currency})
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={formData.initialQarz}
                  onChange={(e) => setFormData({ ...formData, initialQarz: Math.max(0, parseFloat(e.target.value) || 0) })}
                  className={`${inputCls} font-mono tabular-nums`}
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted">{t.address}</label>
              <textarea
                rows={3}
                value={formData.address}
                onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                className={`${inputCls} resize-none`}
              />
            </div>

            {errorMsg && (
              <p role="alert" className="text-sm text-danger">
                {errorMsg}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-line pt-4">
              <Button type="submit" disabled={status === 'saving' || status === 'syncing'}>
                <Save className="h-4 w-4" />
                {status === 'saving' ? t.saving : t.save}
              </Button>

              {status !== 'idle' && status !== 'saving' && (
                <span
                  role="status"
                  className={`flex items-center gap-1.5 text-sm font-medium ${
                    status === 'saved-cloud' ? 'text-ok' : status === 'saved-local' ? 'text-gold' : 'text-cream'
                  }`}
                >
                  {status === 'saved-local' ? <WifiOff className="h-4 w-4" /> : <Wifi className="h-4 w-4" />}
                  {status === 'saved-local' ? t.savedLocal : status === 'saved-cloud' ? t.savedCloud : t.syncing}
                </span>
              )}
            </div>
          </form>

          {!isSupabaseConfigured && (
            <p className="mt-4 border-t border-line/60 pt-3 text-xs text-muted">{t.localOnlyHint}</p>
          )}
        </Card>

        <Card className="p-6 lg:col-span-5">
          <h2 className="text-sm font-semibold text-gold">{t.recentTitle}</h2>
          {recentPatients.length === 0 ? (
            <p className="mt-6 text-sm text-muted">{t.recentEmpty}</p>
          ) : (
            <ul className="mt-4 divide-y divide-line/60">
              {recentPatients.map((patient) => (
                <li key={patient.id ?? patient.client_id} className="flex items-start justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-cream">{patient.name}</p>
                    <p className="mt-0.5 text-xs text-muted">
                      <span className="font-mono tabular-nums">{patient.phone || '—'}</span>
                      {patient.address ? ` · ${patient.address}` : ''}
                    </p>
                  </div>
                  <span className={`shrink-0 text-xs font-medium ${patient.synced ? 'text-ok' : 'text-gold'}`}>
                    {patient.synced ? t.syncedLabel : t.queuedLabel}
                  </span>
                </li>
              ))}
            </ul>
          )}

          <div className="mt-6 border-t border-line pt-3 text-xs text-muted">
            {BRAND.company} · {BRAND.product} · {getTagline(lang)}
          </div>
        </Card>
      </div>
    </div>
  );
}
