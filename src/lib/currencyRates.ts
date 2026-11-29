import type { SupportedCurrency } from '../config/brand';
import type { Store } from './store';

export type ExchangeRates = Record<SupportedCurrency, number>;

export const EXCHANGE_RATES_CHANGED_EVENT = 'systech:exchange-rates-changed';

// Value of 1 unit of each currency expressed in AFN (base reporting currency).
export const DEFAULT_EXCHANGE_RATES: ExchangeRates = {
  AFN: 1,
  USD: 70,
  PKR: 0.25,
  IRT: 0.0012,
};

export const CURRENCY_META: Record<SupportedCurrency, { label: string; exampleUnits: number }> = {
  AFN: { label: 'Afghan Afghani (Base)', exampleUnits: 1 },
  USD: { label: 'US Dollar', exampleUnits: 1 },
  PKR: { label: 'Pakistani Rupee', exampleUnits: 100 },
  IRT: { label: 'Iranian Toman', exampleUnits: 1000 },
};

const MAX_RATE = 1_000_000;

export function sanitizeExchangeRates(raw?: Partial<Record<string, unknown>> | null): ExchangeRates {
  const parseRate = (val: unknown, fallback: number): number => {
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0 || n > MAX_RATE) return fallback;
    return n;
  };

  return {
    AFN: 1,
    USD: parseRate(raw?.USD, DEFAULT_EXCHANGE_RATES.USD),
    PKR: parseRate(raw?.PKR, DEFAULT_EXCHANGE_RATES.PKR),
    IRT: parseRate(raw?.IRT, DEFAULT_EXCHANGE_RATES.IRT),
  };
}

export function validateExchangeRateInput(raw: Record<SupportedCurrency, string>): {
  ok: boolean;
  rates?: ExchangeRates;
  error?: string;
} {
  const result: ExchangeRates = { ...DEFAULT_EXCHANGE_RATES, AFN: 1 };
  for (const code of ['USD', 'PKR', 'IRT'] as const) {
    const parsed = Number(raw[code]);
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > MAX_RATE) {
      return {
        ok: false,
        error: `Enter a valid positive exchange rate for ${code} (value of 1 ${code} in AFN).`,
      };
    }
    result[code] = parsed;
  }
  return { ok: true, rates: result };
}

export function getRateToAfn(currency: string | undefined, rates: ExchangeRates = DEFAULT_EXCHANGE_RATES): number {
  const code = (currency || 'AFN').toUpperCase() as SupportedCurrency;
  if (code === 'AFN') return 1;
  return rates[code] ?? 1;
}

export function convertToAfn(
  amount: number,
  currency: string | undefined,
  rates: ExchangeRates = DEFAULT_EXCHANGE_RATES,
  bookedExchangeRate?: number,
): number {
  const safeAmount = Number(amount);
  if (!Number.isFinite(safeAmount)) return 0;
  const code = (currency || 'AFN').toUpperCase() as SupportedCurrency;
  if (code === 'AFN') return safeAmount;

  // Preserve the entry's booked rate when explicitly recorded (not default 1.0 placeholder for non-AFN),
  // otherwise apply the clinic's live configured rate for that currency.
  const hasBookedRate =
    typeof bookedExchangeRate === 'number' &&
    Number.isFinite(bookedExchangeRate) &&
    bookedExchangeRate > 0 &&
    bookedExchangeRate !== 1;
  const effectiveRate = hasBookedRate ? bookedExchangeRate : getRateToAfn(code, rates);
  return Math.round(safeAmount * effectiveRate * 100) / 100;
}

export async function loadExchangeRates(store: Store): Promise<ExchangeRates> {
  try {
    const rows = await store.list('settings');
    const saved = rows.find((r) => r.id === 'exchange_rates');
    return sanitizeExchangeRates(saved as Record<string, unknown> | undefined);
  } catch {
    return { ...DEFAULT_EXCHANGE_RATES };
  }
}

export async function saveExchangeRates(store: Store, rates: ExchangeRates): Promise<ExchangeRates> {
  const clean = sanitizeExchangeRates(rates);
  await store.put('settings', 'exchange_rates', {
    ...clean,
    updatedAt: new Date().toISOString(),
  });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(EXCHANGE_RATES_CHANGED_EVENT, { detail: clean }));
  }
  return clean;
}
