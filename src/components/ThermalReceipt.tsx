import { useEffect, useState } from 'react';
import { FileText, Plus, Printer, Trash2 } from 'lucide-react';
import { BRAND, CLINIC_PROFILE, type Language, type SupportedCurrency } from '../config/brand';
import { db, type OfflinePatient } from '../lib/offlineSync';
import { Button, Card, inputCls } from './ui';

export interface ReceiptItem {
  name: string;
  quantity: number;
  unitPrice: number;
  total: number;
}

export interface ReceiptData {
  receiptNumber: string;
  date: string;
  patientName: string;
  patientPhone: string;
  items: ReceiptItem[];
  subtotal: number;
  discount: number;
  total: number;
  paid: number;
  balance: number;
  currency: SupportedCurrency | string;
  notes?: string;
}

const I18N: Record<
  Language,
  {
    kicker: string;
    heading: string;
    subtitle: string;
    receipt: string;
    prescription: string;
    printBtn: string;
    receiptNo: string;
    date: string;
    patient: string;
    phone: string;
    item: string;
    qty: string;
    price: string;
    total: string;
    subtotal: string;
    discount: string;
    grandTotal: string;
    paid: string;
    balance: string;
    notes: string;
    thankYou: string;
    poweredBy: string;
    pickPatient: string;
    selectPatientPlaceholder: string;
    paidInput: string;
    discountInput: string;
    addItemTitle: string;
    addItemBtn: string;
    noItemsYet: string;
    itemPlaceholder: string;
  }
> = {
  en: {
    kicker: '80mm Thermal Printer',
    heading: 'Thermal Receipt & Prescription',
    subtitle: 'Compose and print compact 80mm receipts or herbal/Unani prescriptions directly from any browser.',
    receipt: 'RECEIPT',
    prescription: 'PRESCRIPTION',
    printBtn: 'Print 80mm',
    receiptNo: 'Receipt #',
    date: 'Date',
    patient: 'Patient',
    phone: 'Phone',
    item: 'Item',
    qty: 'Qty',
    price: 'Price',
    total: 'Total',
    subtotal: 'Subtotal',
    discount: 'Discount',
    grandTotal: 'Grand Total',
    paid: 'Paid',
    balance: 'Balance Due',
    notes: 'Notes',
    thankYou: 'Thank you for your visit!',
    poweredBy: `Presented by ${BRAND.poweredBy}`,
    pickPatient: 'Load Registered Patient',
    selectPatientPlaceholder: 'Walk-in / enter patient manually',
    paidInput: 'Amount Paid',
    discountInput: 'Discount',
    addItemTitle: 'Add Consultation or Preparation',
    addItemBtn: 'Add Item',
    noItemsYet: 'No items added yet.',
    itemPlaceholder: 'e.g. Herbal Consultation or Formula',
  },
  ps: {
    kicker: '۸۰ ملي متره حرارتي چاپ',
    heading: 'حرارتي رسید او نسخه',
    subtitle: 'د ۸۰ ملي متره حرارتي چاپګر لپاره د کلینیک رسیدونه او نسخې په مستقیم ډول چاپ کړئ.',
    receipt: 'رسید',
    prescription: 'دکتوري نسخه',
    printBtn: 'چاپ کول (80mm)',
    receiptNo: 'د رسید شمیره',
    date: 'نیټه',
    patient: 'ناروغ',
    phone: 'تلیفون',
    item: 'توکی',
    qty: 'شمیر',
    price: 'بیه',
    total: 'ټول',
    subtotal: 'فرعي ټول',
    discount: 'تخفیف',
    grandTotal: 'نهایی ټول',
    paid: 'تادیه شوی',
    balance: 'پاتې بیلانس',
    notes: 'یادداشت',
    thankYou: 'د ستاسو د راتګ څخه مننه!',
    poweredBy: `وړاندې کوونکی: ${BRAND.poweredBy}`,
    pickPatient: 'ثبت شوی ناروغ وټاکئ',
    selectPatientPlaceholder: 'نوی ناروغ (په لاسي ډول ولیکئ)',
    paidInput: 'تادیه شوې اندازه',
    discountInput: 'تخفیف',
    addItemTitle: 'خدمت یا درمل اضافه کړئ',
    addItemBtn: 'اضافه کول',
    noItemsYet: 'تر اوسه هیڅ توکی نه دی اضافه شوی.',
    itemPlaceholder: 'لکه: ګیاهي معاینه یا درمل',
  },
  fa: {
    kicker: 'چاپگر حرارتی ۸۰ میلی‌متری',
    heading: 'رسید حرارتی و نسخه',
    subtitle: 'پیش‌نمایش و چاپ مستقیم رسیدها و نسخه‌های کلینیک در اندازه استاندارد ۸۰ میلی‌متری.',
    receipt: 'رسید',
    prescription: 'نسخه',
    printBtn: 'چاپ ۸۰ میلی‌متری',
    receiptNo: 'شماره رسید',
    date: 'تاریخ',
    patient: 'بیمار',
    phone: 'تلفن',
    item: 'کالا',
    qty: 'تعداد',
    price: 'قیمت',
    total: 'جمع',
    subtotal: 'جمع جزء',
    discount: 'تخفیف',
    grandTotal: 'جمع کل',
    paid: 'پرداخت شده',
    balance: 'مانده بدهی',
    notes: 'یادداشت',
    thankYou: 'از بازدید شما متشکریم!',
    poweredBy: `ارائه شده توسط ${BRAND.poweredBy}`,
    pickPatient: 'انتخاب بیمار ثبت‌شده',
    selectPatientPlaceholder: 'بیمار جدید (ورود دستی)',
    paidInput: 'مبلغ پرداختی',
    discountInput: 'تخفیف',
    addItemTitle: 'افزودن خدمت یا دارو',
    addItemBtn: 'افزودن',
    noItemsYet: 'هنوز موردی اضافه نشده است.',
    itemPlaceholder: 'مثلاً: ویزیت طب گیاهی یا دارو',
  },
};

function makeReceiptNumber(): string {
  const d = new Date();
  const ymd = d.toISOString().slice(0, 10).replace(/-/g, '');
  const suffix = String(d.getHours() * 100 + d.getMinutes()).padStart(4, '0');
  return `SNC-${ymd}-${suffix}`;
}

export const DEFAULT_THERMAL_RECEIPT: ReceiptData = {
  receiptNumber: makeReceiptNumber(),
  date: new Date().toISOString().slice(0, 10),
  patientName: '',
  patientPhone: '',
  items: [],
  subtotal: 0,
  discount: 0,
  total: 0,
  paid: 0,
  balance: 0,
  currency: BRAND.currency,
  notes: '',
};

function recalculateTotals(items: ReceiptItem[], discountInput: number, paidInput: number) {
  const subtotal = items.reduce((sum, item) => sum + item.total, 0);
  const discount = Math.max(0, Math.min(subtotal, discountInput));
  const total = Math.max(0, subtotal - discount);
  const paid = Math.max(0, paidInput);
  const balance = Math.max(0, total - paid);
  return { subtotal, discount, total, paid, balance };
}

export default function ThermalReceipt({
  data,
  type = 'receipt',
  lang = 'en',
}: {
  data?: ReceiptData;
  type?: 'receipt' | 'prescription';
  lang?: Language;
}) {
  const t = I18N[lang];
  const isRTL = lang === 'ps' || lang === 'fa';

  const [docType, setDocType] = useState<'receipt' | 'prescription'>(type);
  const [patients, setPatients] = useState<OfflinePatient[]>([]);
  const [receipt, setReceipt] = useState<ReceiptData>(() => data ?? { ...DEFAULT_THERMAL_RECEIPT, receiptNumber: makeReceiptNumber() });
  const [newItemName, setNewItemName] = useState('');
  const [newItemQty, setNewItemQty] = useState('1');
  const [newItemPrice, setNewItemPrice] = useState('');

  useEffect(() => {
    if (data) setReceipt(data);
  }, [data]);

  useEffect(() => {
    void db.patients
      .reverse()
      .limit(20)
      .toArray()
      .then(setPatients)
      .catch(() => {});
  }, []);

  const updateAmounts = (nextDiscount: number, nextPaid: number) => {
    setReceipt((prev) => ({
      ...prev,
      ...recalculateTotals(prev.items, nextDiscount, nextPaid),
    }));
  };

  const addLineItem = () => {
    const trimmed = newItemName.trim();
    const quantity = Math.max(1, parseInt(newItemQty, 10) || 1);
    const unitPrice = Math.max(0, parseFloat(newItemPrice) || 0);
    if (!trimmed) return;
    const item: ReceiptItem = {
      name: trimmed,
      quantity,
      unitPrice,
      total: quantity * unitPrice,
    };
    setReceipt((prev) => {
      const nextItems = [...prev.items, item];
      return {
        ...prev,
        items: nextItems,
        ...recalculateTotals(nextItems, prev.discount, prev.paid),
      };
    });
    setNewItemName('');
    setNewItemQty('1');
    setNewItemPrice('');
  };

  const removeLineItem = (index: number) => {
    setReceipt((prev) => {
      const nextItems = prev.items.filter((_, i) => i !== index);
      return {
        ...prev,
        items: nextItems,
        ...recalculateTotals(nextItems, prev.discount, prev.paid),
      };
    });
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div dir={isRTL ? 'rtl' : 'ltr'} className="space-y-6">
      <div className="no-print flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium tracking-wider text-gold">{t.kicker}</p>
          <h1 className="mt-1 flex items-center gap-2.5 text-2xl font-semibold text-cream">
            <FileText className="h-6 w-6 text-gold" />
            {t.heading}
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">{t.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center gap-1 rounded-lg border border-line bg-forest/80 p-1">
            {(['receipt', 'prescription'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setDocType(mode)}
                className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition ${
                  docType === mode ? 'bg-gold/20 text-gold' : 'text-muted hover:text-cream'
                }`}
              >
                {mode === 'receipt' ? t.receipt : t.prescription}
              </button>
            ))}
          </div>

          <Button type="button" onClick={handlePrint}>
            <Printer className="h-4 w-4" />
            {t.printBtn} ({docType === 'receipt' ? t.receipt : t.prescription})
          </Button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="no-print space-y-4 p-5 lg:col-span-5">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-muted">{t.pickPatient}</label>
            <select
              onChange={(e) => {
                const chosen = patients.find((p) => p.client_id === e.target.value);
                if (chosen) {
                  setReceipt((prev) => ({
                    ...prev,
                    patientName: chosen.name,
                    patientPhone: chosen.phone || '',
                  }));
                }
              }}
              defaultValue=""
              className={inputCls}
            >
              <option value="">{t.selectPatientPlaceholder}</option>
              {patients.map((p) => (
                <option key={p.client_id} value={p.client_id}>
                  {p.name} {p.phone ? `(${p.phone})` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-muted">{t.patient}</label>
              <input
                type="text"
                value={receipt.patientName}
                onChange={(e) => setReceipt((prev) => ({ ...prev, patientName: e.target.value }))}
                placeholder="Patient full name"
                className={inputCls}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-muted">{t.phone}</label>
              <input
                type="text"
                value={receipt.patientPhone}
                onChange={(e) => setReceipt((prev) => ({ ...prev, patientPhone: e.target.value }))}
                placeholder="+93..."
                className={`${inputCls} font-mono tabular-nums`}
              />
            </div>
          </div>

          <div className="space-y-2.5 border-y border-line py-3.5">
            <p className="text-xs font-medium text-gold">{t.addItemTitle}</p>
            <input
              type="text"
              value={newItemName}
              onChange={(e) => setNewItemName(e.target.value)}
              placeholder={t.itemPlaceholder}
              aria-label={t.item}
              className={inputCls}
            />
            <div className="grid grid-cols-3 gap-2">
              <input
                type="number"
                min="1"
                value={newItemQty}
                onChange={(e) => setNewItemQty(e.target.value)}
                placeholder={t.qty}
                aria-label={t.qty}
                className={`${inputCls} font-mono tabular-nums`}
              />
              <input
                type="number"
                min="0"
                step="any"
                value={newItemPrice}
                onChange={(e) => setNewItemPrice(e.target.value)}
                placeholder={`${t.price} (${receipt.currency})`}
                aria-label={t.price}
                className={`${inputCls} font-mono tabular-nums`}
              />
              <Button type="button" variant="ghost" onClick={addLineItem} className="justify-center">
                <Plus className="h-4 w-4" />
                {t.addItemBtn}
              </Button>
            </div>

            {receipt.items.length > 0 && (
              <ul className="space-y-1 pt-1 text-xs">
                {receipt.items.map((item, idx) => (
                  <li
                    key={`${item.name}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-md border border-line/70 bg-ink/50 px-2.5 py-1.5"
                  >
                    <span className="truncate text-cream">
                      {item.name} × {item.quantity}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono tabular-nums text-gold">
                        {item.total} {receipt.currency}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeLineItem(idx)}
                        aria-label={`Remove ${item.name}`}
                        className="text-muted hover:text-danger"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-muted">
                {t.discountInput} ({receipt.currency})
              </label>
              <input
                type="number"
                min="0"
                value={receipt.discount}
                onChange={(e) => updateAmounts(parseFloat(e.target.value) || 0, receipt.paid)}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-muted">
                {t.paidInput} ({receipt.currency})
              </label>
              <input
                type="number"
                min="0"
                value={receipt.paid}
                onChange={(e) => updateAmounts(receipt.discount, parseFloat(e.target.value) || 0)}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs text-muted">{t.notes}</label>
            <textarea
              rows={2}
              value={receipt.notes || ''}
              onChange={(e) => setReceipt((prev) => ({ ...prev, notes: e.target.value }))}
              placeholder="Dosage, follow-up date, or care instructions"
              className={`${inputCls} resize-none`}
            />
          </div>
        </Card>

        <div className="flex justify-center lg:col-span-7">
          <div
            className="print-area w-[80mm] rounded-lg border border-line bg-white p-[5mm] font-mono text-[11px] leading-relaxed text-black shadow-2xl"
            dir={isRTL ? 'rtl' : 'ltr'}
          >
            <div className="mb-3 border-b border-dashed border-neutral-400 pb-2 text-center">
              <div className="text-sm font-bold tracking-wide">{CLINIC_PROFILE.name}</div>
              <div className="text-[10px]">{CLINIC_PROFILE.field}</div>
              <div className="text-[10px]">{CLINIC_PROFILE.location}</div>
              <div className="mt-1 text-[10px] tabular-nums">{CLINIC_PROFILE.phone}</div>
              <div className="text-[10px]">{CLINIC_PROFILE.website}</div>
            </div>

            <div className="mb-2 text-center text-sm font-bold tracking-wider">
              {docType === 'receipt' ? t.receipt : t.prescription}
            </div>

            <div className="mb-3 space-y-0.5 text-[11px]">
              <div className="flex justify-between">
                <span>{t.receiptNo}:</span>
                <span className="tabular-nums">{receipt.receiptNumber}</span>
              </div>
              <div className="flex justify-between">
                <span>{t.date}:</span>
                <span className="tabular-nums">{receipt.date}</span>
              </div>
              <div className="flex justify-between">
                <span>{t.patient}:</span>
                <span className="font-semibold">{receipt.patientName || '—'}</span>
              </div>
              {receipt.patientPhone && (
                <div className="flex justify-between">
                  <span>{t.phone}:</span>
                  <span className="tabular-nums">{receipt.patientPhone}</span>
                </div>
              )}
            </div>

            <div className="mb-2 border-t border-dashed border-neutral-400 pt-2">
              <table className="w-full text-[11px]">
                <thead>
                  <tr className="border-b border-neutral-400">
                    <th className="py-1 text-start">{t.item}</th>
                    <th className="py-1 text-center">{t.qty}</th>
                    <th className="py-1 text-end">{t.price}</th>
                    <th className="py-1 text-end">{t.total}</th>
                  </tr>
                </thead>
                <tbody>
                  {receipt.items.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-3 text-center text-[10px] text-neutral-500">
                        {t.noItemsYet}
                      </td>
                    </tr>
                  ) : (
                    receipt.items.map((item, idx) => (
                      <tr key={`${item.name}-${idx}`}>
                        <td className="py-1 pe-1">{item.name}</td>
                        <td className="py-1 text-center tabular-nums">{item.quantity}</td>
                        <td className="py-1 text-end tabular-nums">{item.unitPrice}</td>
                        <td className="py-1 text-end font-semibold tabular-nums">{item.total}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="space-y-1 border-t border-dashed border-neutral-400 pt-2 text-[11px] tabular-nums">
              <div className="flex justify-between">
                <span>{t.subtotal}:</span>
                <span>
                  {receipt.subtotal} {receipt.currency}
                </span>
              </div>
              {receipt.discount > 0 && (
                <div className="flex justify-between text-red-700">
                  <span>{t.discount}:</span>
                  <span>
                    -{receipt.discount} {receipt.currency}
                  </span>
                </div>
              )}
              <div className="flex justify-between border-t border-neutral-400 pt-1 text-xs font-bold">
                <span>{t.grandTotal}:</span>
                <span>
                  {receipt.total} {receipt.currency}
                </span>
              </div>
              <div className="flex justify-between">
                <span>{t.paid}:</span>
                <span>
                  {receipt.paid} {receipt.currency}
                </span>
              </div>
              {receipt.balance > 0 && (
                <div className="flex justify-between font-bold text-red-700">
                  <span>{t.balance}:</span>
                  <span>
                    {receipt.balance} {receipt.currency}
                  </span>
                </div>
              )}
            </div>

            {receipt.notes && (
              <div className="mt-3 border-t border-dashed border-neutral-400 pt-2 text-[11px]">
                <div className="mb-0.5 font-semibold">{t.notes}:</div>
                <div>{receipt.notes}</div>
              </div>
            )}

            <div className="mt-4 border-t border-dashed border-neutral-400 pt-2 text-center text-[10px]">
              <div className="text-[11px] font-semibold">{t.thankYou}</div>
              <div className="mt-1 text-[9px] leading-snug text-neutral-600">
                Complementary traditional &amp; natural care regulated under Afghanistan Ministry of Health guidelines.
              </div>
              <div className="mt-1 text-[9px] text-neutral-500">{t.poweredBy}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
