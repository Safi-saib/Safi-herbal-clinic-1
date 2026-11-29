import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowRightLeft, BookOpen, Plus, Search, Wallet } from 'lucide-react';
import {
  OFFLINE_SYNC_EVENT,
  calculateQarzSummary,
  db,
  saveQarzTransactionOffline,
  type OfflineQarzTransaction,
} from '../lib/offlineSync';
import {
  DEFAULT_EXCHANGE_RATES,
  EXCHANGE_RATES_CHANGED_EVENT,
  convertToAfn,
  getRateToAfn,
  loadExchangeRates,
  type ExchangeRates,
} from '../lib/currencyRates';
import { store } from '../lib/store';
import { isSupabaseConfigured, supabase } from '../lib/supabaseClient';
import { BRAND, type Language, type SupportedCurrency } from '../config/brand';
import { Button, Card, EmptyState, Modal, inputCls } from './ui';

const I18N: Record<
  Language,
  {
    kicker: string;
    title: string;
    subtitle: string;
    addEntry: string;
    searchPlaceholder: string;
    allEntities: string;
    patient: string;
    supplier: string;
    patientReceivable: string;
    supplierPayable: string;
    totalPayments: string;
    netPosition: string;
    date: string;
    entity: string;
    type: string;
    description: string;
    amount: string;
    syncStatus: string;
    debit: string;
    credit: string;
    payment: string;
    synced: string;
    queued: string;
    empty: string;
    modalTitle: string;
    entityName: string;
    entityType: string;
    transactionType: string;
    currency: string;
    cancel: string;
    save: string;
    saving: string;
  }
> = {
  en: {
    kicker: 'Credit & balances',
    title: 'Qarz (Credit) Ledger',
    subtitle: 'Track patient credit balances, supplier payables, and partial payments across AFN, USD, PKR, and IRT.',
    addEntry: 'Add Qarz Entry',
    searchPlaceholder: 'Search by name or description…',
    allEntities: 'All',
    patient: 'Patient',
    supplier: 'Supplier',
    patientReceivable: 'Patient Qarz (Receivable)',
    supplierPayable: 'Supplier Qarz (Payable)',
    totalPayments: 'Payments Recorded',
    netPosition: 'Net Credit Position',
    date: 'Date',
    entity: 'Account',
    type: 'Type',
    description: 'Description',
    amount: 'Amount',
    syncStatus: 'Sync',
    debit: 'Debit (Owed)',
    credit: 'Credit',
    payment: 'Payment',
    synced: 'Synced',
    queued: 'Local queue',
    empty: 'No Qarz transactions recorded yet. Register a patient with initial Qarz or add a ledger entry.',
    modalTitle: 'New Qarz Ledger Entry',
    entityName: 'Patient or Supplier Name',
    entityType: 'Account Type',
    transactionType: 'Transaction Type',
    currency: 'Currency',
    cancel: 'Cancel',
    save: 'Save Entry',
    saving: 'Saving…',
  },
  ps: {
    kicker: 'قرض او بیلانس',
    title: 'د قرض (کریدت) دفتر',
    subtitle: 'د ناروغانو قرضونه، د عرضه کونکو حسابونه او تادیات په AFN، USD، PKR او IRT کې تعقیب کړئ.',
    addEntry: 'نوی قرض ثبت کړئ',
    searchPlaceholder: 'د نوم یا تفصیل له مخې لټون…',
    allEntities: 'ټول',
    patient: 'ناروغ',
    supplier: 'عرضه کونکی',
    patientReceivable: 'د ناروغانو قرض (راتلونکی)',
    supplierPayable: 'د عرضه کونکو قرض (ورکول)',
    totalPayments: 'ثبت شوي تادیات',
    netPosition: 'خالص بیلانس',
    date: 'نیټه',
    entity: 'حساب',
    type: 'ډول',
    description: 'تفصیل',
    amount: 'مبلغ',
    syncStatus: 'حالت',
    debit: 'قرض (پور)',
    credit: 'کریدت',
    payment: 'تادیه',
    synced: 'همغږی شوی',
    queued: 'سیمه ایز',
    empty: 'تر اوسه هیڅ قرض نه دی ثبت شوی. د لومړي قرض ثبتولو لپاره تڼۍ کلیک کړئ.',
    modalTitle: 'د قرض نوی ثبت',
    entityName: 'د ناروغ یا عرضه کونکي نوم',
    entityType: 'د حساب ډول',
    transactionType: 'د معاملې ډول',
    currency: 'اسعار',
    cancel: 'لغوه',
    save: 'ثبت کول',
    saving: 'ثبت کیږي…',
  },
  fa: {
    kicker: 'قرض و بیلانس',
    title: 'دفتر قرضه (کریدت)',
    subtitle: 'مدیریت قرضه‌های بیماران، حساب‌های تأمین‌کنندگان و پرداخت‌های جزئی در ارزهای AFN، USD، PKR و IRT.',
    addEntry: 'ثبت قرضه جدید',
    searchPlaceholder: 'جستجو بر اساس نام یا توضیحات…',
    allEntities: 'همه',
    patient: 'بیمار',
    supplier: 'تأمین‌کننده',
    patientReceivable: 'قرضه بیماران (طلب)',
    supplierPayable: 'قرضه تأمین‌کنندگان (بدهی)',
    totalPayments: 'پرداخت‌های ثبت‌شده',
    netPosition: 'خالص موقعیت قرضه',
    date: 'تاریخ',
    entity: 'حساب',
    type: 'نوع',
    description: 'توضیحات',
    amount: 'مبلغ',
    syncStatus: 'وضعیت',
    debit: 'بدهی (قرض)',
    credit: 'بستانکار',
    payment: 'پرداخت',
    synced: 'همگام‌شده',
    queued: 'صف محلی',
    empty: 'هنوز هیچ تراکنش قرضه‌ای ثبت نشده است. اولین مورد را ثبت کنید.',
    modalTitle: 'ثبت مورد جدید در دفتر قرضه',
    entityName: 'نام بیمار یا تأمین‌کننده',
    entityType: 'نوع حساب',
    transactionType: 'نوع تراکنش',
    currency: 'ارز',
    cancel: 'انصراف',
    save: 'ذخیره',
    saving: 'در حال ذخیره…',
  },
};

export default function QarzLedger({ lang = 'en' }: { lang?: Language }) {
  const t = I18N[lang];
  const isRTL = lang === 'ps' || lang === 'fa';

  const [entries, setEntries] = useState<OfflineQarzTransaction[]>([]);
  const [rates, setRates] = useState<ExchangeRates>(DEFAULT_EXCHANGE_RATES);
  const [search, setSearch] = useState('');
  const [entityFilter, setEntityFilter] = useState<'all' | 'patient' | 'supplier'>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    entity_type: 'patient' as 'patient' | 'supplier',
    entity_name: '',
    transaction_type: 'debit' as 'debit' | 'credit' | 'payment',
    amount: '',
    currency: BRAND.currency as SupportedCurrency,
    description: '',
  });

  const loadEntries = async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.onLine && isSupabaseConfigured && supabase) {
        const { data, error } = await supabase
          .from('qarz_ledger')
          .select('*')
          .order('created_at', { ascending: false });
        if (!error && data) {
          setEntries(
            data.map((row) => ({
              client_id: String(row.id),
              clinic_id: String(row.clinic_id ?? 'default-clinic-id'),
              entity_type: row.entity_type === 'supplier' ? 'supplier' : 'patient',
              entity_id: String(row.entity_id ?? ''),
              entity_name: String(row.entity_name ?? row.entity_id ?? 'Account'),
              transaction_type: row.transaction_type,
              amount: Number(row.amount ?? 0),
              currency: (row.currency as SupportedCurrency) || BRAND.currency,
              exchange_rate: Number(row.exchange_rate ?? 1),
              description: String(row.description ?? ''),
              created_at: String(row.created_at ?? new Date().toISOString()),
              synced: true,
            })),
          );
          return;
        }
      }
      const localRows = await db.qarz_ledger.orderBy('created_at').reverse().toArray();
      setEntries(localRows);
    } catch {
      const localRows = await db.qarz_ledger.toArray();
      setEntries(localRows.reverse());
    }
  };

  useEffect(() => {
    void loadEntries();
    void loadExchangeRates(store).then(setRates);
    const onChanged = () => void loadEntries();
    const onRatesChanged = () => void loadExchangeRates(store).then(setRates);
    window.addEventListener(OFFLINE_SYNC_EVENT, onChanged);
    window.addEventListener(EXCHANGE_RATES_CHANGED_EVENT, onRatesChanged);
    return () => {
      window.removeEventListener(OFFLINE_SYNC_EVENT, onChanged);
      window.removeEventListener(EXCHANGE_RATES_CHANGED_EVENT, onRatesChanged);
    };
  }, []);

  const summary = useMemo(() => calculateQarzSummary(entries, rates), [entries, rates]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((row) => {
      if (entityFilter !== 'all' && row.entity_type !== entityFilter) return false;
      if (!q) return true;
      return (
        row.entity_name.toLowerCase().includes(q) ||
        row.description.toLowerCase().includes(q) ||
        row.currency.toLowerCase().includes(q)
      );
    });
  }, [entries, entityFilter, search]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const amountNum = parseFloat(form.amount);
    if (!form.entity_name.trim() || !Number.isFinite(amountNum) || amountNum <= 0) return;

    setSaving(true);
    try {
      await saveQarzTransactionOffline({
        clinic_id: 'default-clinic-id',
        entity_type: form.entity_type,
        entity_id: `acct-${form.entity_name.trim().toLowerCase().replace(/\s+/g, '-')}`,
        entity_name: form.entity_name.trim(),
        transaction_type: form.transaction_type,
        amount: amountNum,
        currency: form.currency,
        exchange_rate: getRateToAfn(form.currency, rates),
        description: form.description.trim() || (form.transaction_type === 'payment' ? 'Payment received' : 'Credit entry'),
      });
      await loadEntries();
      setForm({
        entity_type: 'patient',
        entity_name: '',
        transaction_type: 'debit',
        amount: '',
        currency: BRAND.currency,
        description: '',
      });
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const formatAmt = (val: number, cur: string = BRAND.currency) =>
    `${cur} ${val.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

  const txLabel = (type: OfflineQarzTransaction['transaction_type']) =>
    type === 'debit' ? t.debit : type === 'credit' ? t.credit : t.payment;

  return (
    <div dir={isRTL ? 'rtl' : 'ltr'} className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium tracking-wider text-gold">{t.kicker}</p>
          <h1 className="mt-1 flex items-center gap-2.5 text-2xl font-semibold text-cream">
            <BookOpen className="h-6 w-6 text-gold" />
            {t.title}
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">{t.subtitle}</p>
        </div>
        <Button type="button" onClick={() => setModalOpen(true)}>
          <Plus className="h-4 w-4" />
          {t.addEntry}
        </Button>
      </div>

      {/* Summary KPI cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs font-medium text-muted">{t.patientReceivable}</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-gold">
            {formatAmt(summary.patientReceivable)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-muted">{t.supplierPayable}</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-danger">
            {formatAmt(summary.supplierPayable)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-muted">{t.totalPayments}</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-ok">
            {formatAmt(summary.totalPayments)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-muted">{t.netPosition}</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-cream">
            {formatAmt(summary.netPosition)}
          </p>
        </Card>
      </div>

      {/* Active exchange rates strip */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
        <span className="inline-flex items-center gap-1.5 font-medium text-cream">
          <ArrowRightLeft className="h-3.5 w-3.5 text-gold" />
          Normalized to AFN
        </span>
        <span aria-hidden="true">·</span>
        <span className="font-mono tabular-nums">1 USD = {rates.USD} AFN</span>
        <span aria-hidden="true">·</span>
        <span className="font-mono tabular-nums">1 PKR = {rates.PKR} AFN</span>
        <span aria-hidden="true">·</span>
        <span className="font-mono tabular-nums">1 IRT = {rates.IRT} AFN</span>
      </div>

      {/* Filter toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative min-w-64 flex-1">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.searchPlaceholder}
            className={`${inputCls} ps-9`}
          />
        </div>
        <div className="inline-flex items-center gap-1 rounded-lg border border-line bg-forest/80 p-1">
          {(['all', 'patient', 'supplier'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setEntityFilter(tab)}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition ${
                entityFilter === tab ? 'bg-gold/20 text-gold' : 'text-muted hover:text-cream'
              }`}
            >
              {tab === 'all' ? t.allEntities : tab === 'patient' ? t.patient : t.supplier}
            </button>
          ))}
        </div>
      </div>

      {/* Ledger table */}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-xs font-medium text-muted">
                <th className="px-4 py-3 text-start">{t.date}</th>
                <th className="px-4 py-3 text-start">{t.entity}</th>
                <th className="px-4 py-3 text-start">{t.type}</th>
                <th className="px-4 py-3 text-start">{t.description}</th>
                <th className="px-4 py-3 text-end">{t.amount}</th>
                <th className="px-4 py-3 text-end">{t.syncStatus}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/60">
              {filtered.map((row) => (
                <tr key={row.id ?? row.client_id} className="hover:bg-forest-2/40">
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-xs tabular-nums text-muted">
                    {new Date(row.created_at).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-3">
                    <span className="font-medium text-cream">{row.entity_name}</span>
                    <span className="ms-2 text-xs text-muted">
                      · {row.entity_type === 'patient' ? t.patient : t.supplier}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <span
                      className={`text-xs font-medium ${
                        row.transaction_type === 'payment'
                          ? 'text-ok'
                          : row.transaction_type === 'debit'
                            ? 'text-gold'
                            : 'text-danger'
                      }`}
                    >
                      {txLabel(row.transaction_type)}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-muted">{row.description || '—'}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-end font-mono font-semibold tabular-nums text-cream">
                    <div>{formatAmt(row.amount, row.currency)}</div>
                    {row.currency !== 'AFN' && (
                      <div className="text-[11px] font-normal text-muted">
                        ≈ {formatAmt(convertToAfn(row.amount, row.currency, rates, row.exchange_rate), 'AFN')}
                      </div>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-end text-xs">
                    <span className={row.synced ? 'text-ok' : 'text-gold'}>
                      {row.synced ? t.synced : t.queued}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {filtered.length === 0 && <EmptyState text={t.empty} />}
        </div>
      </Card>

      {modalOpen && (
        <Modal title={t.modalTitle} onClose={() => !saving && setModalOpen(false)}>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs text-muted">{t.entityType}</label>
                <select
                  value={form.entity_type}
                  onChange={(e) => setForm({ ...form, entity_type: e.target.value as 'patient' | 'supplier' })}
                  className={inputCls}
                >
                  <option value="patient">{t.patient}</option>
                  <option value="supplier">{t.supplier}</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted">{t.transactionType}</label>
                <select
                  value={form.transaction_type}
                  onChange={(e) =>
                    setForm({ ...form, transaction_type: e.target.value as 'debit' | 'credit' | 'payment' })
                  }
                  className={inputCls}
                >
                  <option value="debit">{t.debit}</option>
                  <option value="payment">{t.payment}</option>
                  <option value="credit">{t.credit}</option>
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs text-muted">{t.entityName}</label>
              <input
                type="text"
                required
                value={form.entity_name}
                onChange={(e) => setForm({ ...form, entity_name: e.target.value })}
                className={inputCls}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 flex items-center gap-1 text-xs text-muted">
                  <Wallet className="h-3.5 w-3.5 text-gold" /> {t.amount}
                </label>
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  required
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                  className={`${inputCls} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted">{t.currency}</label>
                <select
                  value={form.currency}
                  onChange={(e) => setForm({ ...form, currency: e.target.value as SupportedCurrency })}
                  className={inputCls}
                >
                  {BRAND.supportedCurrencies.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {form.currency !== 'AFN' && Number(form.amount) > 0 && (
              <p className="font-mono text-xs tabular-nums text-gold">
                ≈ {formatAmt(convertToAfn(Number(form.amount), form.currency, rates), 'AFN')} (1 {form.currency} ={' '}
                {getRateToAfn(form.currency, rates)} AFN)
              </p>
            )}

            <div>
              <label className="mb-1 block text-xs text-muted">{t.description}</label>
              <input
                type="text"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className={inputCls}
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" disabled={saving} onClick={() => setModalOpen(false)}>
                {t.cancel}
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? t.saving : t.save}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
