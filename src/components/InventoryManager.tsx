import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { AlertTriangle, Calendar, Minus, Package, Plus, Search } from 'lucide-react';
import {
  OFFLINE_SYNC_EVENT,
  adjustMedicineStockOffline,
  calculateInventoryStats,
  db,
  ensureSampleMedicines,
  getDaysUntilExpiry,
  getMedicineStatus,
  saveMedicineOffline,
  type OfflineMedicine,
} from '../lib/offlineSync';
import { isSupabaseConfigured, supabase } from '../lib/supabaseClient';
import { BRAND, type Language, type SupportedCurrency } from '../config/brand';
import { Button, Card, EmptyState, Modal, inputCls } from './ui';

const I18N: Record<
  Language,
  {
    kicker: string;
    title: string;
    subtitle: string;
    addMedicine: string;
    search: string;
    nameEn: string;
    namePs: string;
    nameFa: string;
    category: string;
    batch: string;
    quantity: string;
    threshold: string;
    expiry: string;
    price: string;
    currency: string;
    all: string;
    lowStock: string;
    expiringSoon: string;
    expired: string;
    inStock: string;
    daysLeft: string;
    units: string;
    empty: string;
    modalTitle: string;
    cancel: string;
    save: string;
    saving: string;
    dispenseOne: string;
    restockTen: string;
  }
> = {
  en: {
    kicker: 'Offline-ready pharmacy stock',
    title: 'Medicine Inventory',
    subtitle: 'Monitor batch numbers, expiry dates, and low-stock thresholds across English, Pashto, and Dari.',
    addMedicine: 'Add Medicine',
    search: 'Search medicines or batch #…',
    nameEn: 'Medicine Name (English)',
    namePs: 'Medicine Name (Pashto)',
    nameFa: 'Medicine Name (Dari)',
    category: 'Category',
    batch: 'Batch #',
    quantity: 'Quantity',
    threshold: 'Low-Stock Threshold',
    expiry: 'Expiry Date',
    price: 'Selling Price',
    currency: 'Currency',
    all: 'All Medicines',
    lowStock: 'Low Stock',
    expiringSoon: 'Expiring Soon',
    expired: 'Expired',
    inStock: 'In Stock',
    daysLeft: 'days left',
    units: 'units',
    empty: 'No medicines match this filter.',
    modalTitle: 'Add Medicine to Inventory',
    cancel: 'Cancel',
    save: 'Save Medicine',
    saving: 'Saving…',
    dispenseOne: 'Dispense 1',
    restockTen: 'Restock +10',
  },
  ps: {
    kicker: 'د درملتون زیرمه',
    title: 'د درملو زیرمه',
    subtitle: 'د درملو بچ شمیرې، د پای نیټې او کمې زیرمې خبرتیاوې په پښتو، دري او انګلیسي کې وڅارئ.',
    addMedicine: 'درمل اضافه کړئ',
    search: 'د درملو یا بچ لټون…',
    nameEn: 'د درملو نوم (انګلیسي)',
    namePs: 'د درملو نوم (پښتو)',
    nameFa: 'د درملو نوم (دري)',
    category: 'کټګوري',
    batch: 'بچ شمیره',
    quantity: 'شمیر',
    threshold: 'د کمې زیرمې حد',
    expiry: 'د پای نیټه',
    price: 'پلورنې بیه',
    currency: 'اسعار',
    all: 'ټول درمل',
    lowStock: 'لږ زیرمه',
    expiringSoon: 'ژر پای ته رسیږي',
    expired: 'پای ته رسیدلی',
    inStock: 'په زیرمه کې',
    daysLeft: 'ورځې پاتې',
    units: 'واحدونه',
    empty: 'هیڅ درمل ونه موندل شول.',
    modalTitle: 'نوي درمل اضافه کړئ',
    cancel: 'لغوه',
    save: 'ثبت کول',
    saving: 'ثبت کیږي…',
    dispenseOne: '۱ مصرف',
    restockTen: '+۱۰ اضافه',
  },
  fa: {
    kicker: 'انبار دارویی آفلاین',
    title: 'موجودی داروها',
    subtitle: 'کنترل شماره بچ، تاریخ انقضا و هشدار کمبود موجودی به زبان‌های فارسی، پشتو و انگلیسی.',
    addMedicine: 'افزودن دارو',
    search: 'جستجوی دارو یا شماره بچ…',
    nameEn: 'نام دارو (انگلیسی)',
    namePs: 'نام دارو (پشتو)',
    nameFa: 'نام دارو (دری)',
    category: 'دسته‌بندی',
    batch: 'شماره بچ',
    quantity: 'تعداد',
    threshold: 'حد هشدار کمبود',
    expiry: 'تاریخ انقضا',
    price: 'قیمت فروش',
    currency: 'ارز',
    all: 'همه داروها',
    lowStock: 'موجودی کم',
    expiringSoon: 'به زودی منقضی',
    expired: 'منقضی شده',
    inStock: 'در موجودی',
    daysLeft: 'روز باقیمانده',
    units: 'واحد',
    empty: 'هیچ دارویی با این فیلتر یافت نشد.',
    modalTitle: 'افزودن داروی جدید',
    cancel: 'انصراف',
    save: 'ذخیره دارو',
    saving: 'در حال ذخیره…',
    dispenseOne: 'فروش ۱',
    restockTen: 'افزایش ۱۰+',
  },
};

export default function InventoryManager({ lang = 'en' }: { lang?: Language }) {
  const t = I18N[lang];
  const isRTL = lang === 'ps' || lang === 'fa';

  const [medicines, setMedicines] = useState<OfflineMedicine[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [filter, setFilter] = useState<'all' | 'low-stock' | 'expiring-soon' | 'expired'>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    name_en: '',
    name_ps: '',
    name_fa: '',
    category: 'Medicine',
    unit: 'Tablet',
    batch_number: '',
    quantity_in_stock: '50',
    low_stock_threshold: '15',
    expiry_date: new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10),
    selling_price: '20',
    currency: BRAND.currency as SupportedCurrency,
  });

  const loadMedicines = async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.onLine && isSupabaseConfigured && supabase) {
        const { data, error } = await supabase
          .from('medicines')
          .select('*')
          .order('expiry_date', { ascending: true });
        if (!error && data && data.length > 0) {
          setMedicines(
            data.map((m) => ({
              client_id: String(m.id),
              name_en: String(m.name_en ?? ''),
              name_ps: m.name_ps ? String(m.name_ps) : undefined,
              name_fa: m.name_fa ? String(m.name_fa) : undefined,
              category: String(m.category ?? 'Medicine'),
              unit: String(m.unit ?? 'Tablet'),
              batch_number: String(m.batch_number ?? '—'),
              quantity_in_stock: Number(m.quantity_in_stock ?? 0),
              low_stock_threshold: Number(m.low_stock_threshold ?? 10),
              expiry_date: String(m.expiry_date ?? ''),
              selling_price: Number(m.selling_price ?? 0),
              currency: (m.currency as SupportedCurrency) || BRAND.currency,
              created_at: String(m.created_at ?? new Date().toISOString()),
              synced: true,
            })),
          );
          return;
        }
      }
      const local = await ensureSampleMedicines();
      setMedicines(local);
    } catch {
      const local = await db.medicines.toArray();
      setMedicines(local);
    }
  };

  useEffect(() => {
    void loadMedicines();
    const onChanged = () => void loadMedicines();
    window.addEventListener(OFFLINE_SYNC_EVENT, onChanged);
    return () => window.removeEventListener(OFFLINE_SYNC_EVENT, onChanged);
  }, []);

  const displayName = (m: OfflineMedicine) =>
    (lang === 'ps' ? m.name_ps : lang === 'fa' ? m.name_fa : m.name_en) || m.name_en;

  const stats = useMemo(() => calculateInventoryStats(medicines), [medicines]);

  const filteredMedicines = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return medicines.filter((medicine) => {
      const matchesSearch =
        !q ||
        displayName(medicine).toLowerCase().includes(q) ||
        medicine.name_en.toLowerCase().includes(q) ||
        medicine.batch_number.toLowerCase().includes(q) ||
        medicine.category.toLowerCase().includes(q);
      if (!matchesSearch) return false;
      if (filter === 'all') return true;
      return getMedicineStatus(medicine) === filter;
    });
  }, [medicines, searchTerm, filter, lang]);

  const handleAddMedicine = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.name_en.trim()) return;
    setSaving(true);
    try {
      await saveMedicineOffline({
        name_en: form.name_en.trim(),
        name_ps: form.name_ps.trim() || undefined,
        name_fa: form.name_fa.trim() || undefined,
        category: form.category.trim() || 'Medicine',
        unit: form.unit.trim() || 'Tablet',
        batch_number: form.batch_number.trim() || `B-${Date.now().toString().slice(-4)}`,
        quantity_in_stock: Math.max(0, parseInt(form.quantity_in_stock, 10) || 0),
        low_stock_threshold: Math.max(0, parseInt(form.low_stock_threshold, 10) || 10),
        expiry_date: form.expiry_date,
        selling_price: Math.max(0, parseFloat(form.selling_price) || 0),
        currency: form.currency,
      });
      await loadMedicines();
      setForm({
        name_en: '',
        name_ps: '',
        name_fa: '',
        category: 'Medicine',
        unit: 'Tablet',
        batch_number: '',
        quantity_in_stock: '50',
        low_stock_threshold: '15',
        expiry_date: new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10),
        selling_price: '20',
        currency: BRAND.currency,
      });
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleQuickAdjust = async (medicine: OfflineMedicine, delta: number) => {
    await adjustMedicineStockOffline(
      medicine,
      delta,
      delta < 0 ? 'sale' : 'purchase',
      delta < 0 ? 'Quick dispense' : 'Quick restock',
    );
    await loadMedicines();
  };

  const statusMeta = (status: ReturnType<typeof getMedicineStatus>) => {
    if (status === 'expired') return { label: t.expired, textCls: 'text-danger', borderCls: 'border-danger/50' };
    if (status === 'expiring-soon') return { label: t.expiringSoon, textCls: 'text-gold', borderCls: 'border-gold/50' };
    if (status === 'low-stock') return { label: t.lowStock, textCls: 'text-gold', borderCls: 'border-gold/40' };
    return { label: t.inStock, textCls: 'text-ok', borderCls: 'border-line' };
  };

  return (
    <div dir={isRTL ? 'rtl' : 'ltr'} className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium tracking-wider text-gold">{t.kicker}</p>
          <h1 className="mt-1 flex items-center gap-2.5 text-2xl font-semibold text-cream">
            <Package className="h-6 w-6 text-gold" />
            {t.title}
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">{t.subtitle}</p>
        </div>
        <Button type="button" onClick={() => setModalOpen(true)}>
          <Plus className="h-4 w-4" />
          {t.addMedicine}
        </Button>
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs font-medium text-muted">{t.inStock}</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-cream">{stats.total}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-muted">{t.lowStock}</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-gold">{stats.lowStock}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-muted">{t.expiringSoon}</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-gold">{stats.expiringSoon}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-muted">{t.expired}</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-danger">{stats.expired}</p>
        </Card>
      </div>

      {/* Search & filter controls */}
      <div className="flex flex-col gap-3 md:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input
            type="text"
            placeholder={t.search}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className={`${inputCls} ps-9`}
          />
        </div>
        <select
          value={filter}
          onChange={(e) => setFilter(e.target.value as 'all' | 'low-stock' | 'expiring-soon' | 'expired')}
          className={`${inputCls} md:w-52`}
        >
          <option value="all">{t.all}</option>
          <option value="low-stock">{t.lowStock}</option>
          <option value="expiring-soon">{t.expiringSoon}</option>
          <option value="expired">{t.expired}</option>
        </select>
      </div>

      {/* Inventory grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {filteredMedicines.map((medicine) => {
          const status = getMedicineStatus(medicine);
          const meta = statusMeta(status);
          const daysLeft = getDaysUntilExpiry(medicine.expiry_date);
          const name = displayName(medicine);

          return (
            <Card key={medicine.id ?? medicine.client_id} className={`p-5 ${meta.borderCls}`}>
              <div className="mb-3 flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <h3 className="truncate text-base font-semibold text-cream">{name}</h3>
                  <p className="mt-0.5 text-xs text-muted">
                    {medicine.category} · <span className={`font-medium ${meta.textCls}`}>{meta.label}</span>
                  </p>
                </div>
                {status === 'expired' && <AlertTriangle className="h-5 w-5 shrink-0 text-danger" />}
              </div>

              <div className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted">{t.batch}</span>
                  <span className="font-mono text-xs tabular-nums text-cream">{medicine.batch_number}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">{t.quantity}</span>
                  <span
                    className={`font-mono font-semibold tabular-nums ${
                      medicine.quantity_in_stock <= medicine.low_stock_threshold ? 'text-gold' : 'text-cream'
                    }`}
                  >
                    {medicine.quantity_in_stock} {t.units}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">{t.expiry}</span>
                  <span
                    className={`inline-flex items-center gap-1 font-mono text-xs tabular-nums ${
                      status === 'expired' ? 'font-semibold text-danger' : status === 'expiring-soon' ? 'font-semibold text-gold' : 'text-cream'
                    }`}
                  >
                    <Calendar className="h-3.5 w-3.5" />
                    {medicine.expiry_date ? new Date(medicine.expiry_date).toLocaleDateString() : '—'}
                  </span>
                </div>
                {status === 'expiring-soon' && daysLeft >= 0 && (
                  <p className="text-xs font-medium text-gold">
                    {daysLeft} {t.daysLeft}
                  </p>
                )}
                <div className="flex items-center justify-between border-t border-line pt-2.5">
                  <span className="text-muted">{t.price}</span>
                  <span className="font-mono font-semibold tabular-nums text-gold">
                    {medicine.selling_price} {medicine.currency}
                  </span>
                </div>
              </div>

              <div className="mt-4 flex items-center justify-end gap-2 border-t border-line/60 pt-3">
                <button
                  type="button"
                  onClick={() => void handleQuickAdjust(medicine, -1)}
                  disabled={medicine.quantity_in_stock <= 0}
                  className="inline-flex items-center gap-1 rounded-md border border-line px-2.5 py-1.5 text-xs text-cream transition hover:border-gold hover:text-gold disabled:opacity-40"
                >
                  <Minus className="h-3 w-3" /> {t.dispenseOne}
                </button>
                <button
                  type="button"
                  onClick={() => void handleQuickAdjust(medicine, 10)}
                  className="inline-flex items-center gap-1 rounded-md border border-line px-2.5 py-1.5 text-xs text-cream transition hover:border-ok hover:text-ok"
                >
                  <Plus className="h-3 w-3" /> {t.restockTen}
                </button>
              </div>
            </Card>
          );
        })}
      </div>

      {filteredMedicines.length === 0 && (
        <Card>
          <EmptyState text={t.empty} />
        </Card>
      )}

      {modalOpen && (
        <Modal title={t.modalTitle} onClose={() => !saving && setModalOpen(false)}>
          <form onSubmit={handleAddMedicine} className="space-y-3.5">
            <div>
              <label className="mb-1 block text-xs text-muted">{t.nameEn} *</label>
              <input
                type="text"
                required
                value={form.name_en}
                onChange={(e) => setForm({ ...form, name_en: e.target.value })}
                className={inputCls}
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-muted">{t.namePs}</label>
                <input
                  type="text"
                  value={form.name_ps}
                  onChange={(e) => setForm({ ...form, name_ps: e.target.value })}
                  className={inputCls}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted">{t.nameFa}</label>
                <input
                  type="text"
                  value={form.name_fa}
                  onChange={(e) => setForm({ ...form, name_fa: e.target.value })}
                  className={inputCls}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs text-muted">{t.category}</label>
                <input
                  type="text"
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  className={inputCls}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted">{t.batch}</label>
                <input
                  type="text"
                  value={form.batch_number}
                  onChange={(e) => setForm({ ...form, batch_number: e.target.value })}
                  className={`${inputCls} font-mono`}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs text-muted">{t.quantity}</label>
                <input
                  type="number"
                  min="0"
                  value={form.quantity_in_stock}
                  onChange={(e) => setForm({ ...form, quantity_in_stock: e.target.value })}
                  className={`${inputCls} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted">{t.threshold}</label>
                <input
                  type="number"
                  min="0"
                  value={form.low_stock_threshold}
                  onChange={(e) => setForm({ ...form, low_stock_threshold: e.target.value })}
                  className={`${inputCls} font-mono tabular-nums`}
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="mb-1 block text-xs text-muted">{t.expiry}</label>
                <input
                  type="date"
                  value={form.expiry_date}
                  onChange={(e) => setForm({ ...form, expiry_date: e.target.value })}
                  className={`${inputCls} font-mono`}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted">{t.price}</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.selling_price}
                  onChange={(e) => setForm({ ...form, selling_price: e.target.value })}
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
