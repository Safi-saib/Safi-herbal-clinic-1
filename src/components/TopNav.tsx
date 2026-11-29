import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Globe, Keyboard, LogOut, MessageSquareText } from 'lucide-react';
import { BRAND, type Language } from '../config/brand';

interface NavItem {
  page: string;
  label: string;
}

interface NavGroup {
  id: string;
  label: string;
  page?: string;
  items?: NavItem[];
  ownerOnly?: boolean;
}

export const NAV: NavGroup[] = [
  { id: 'overview', label: 'Overview', page: 'overview' },
  {
    id: 'reception',
    label: 'Reception',
    items: [
      { page: 'patients', label: 'Patients' },
      { page: 'offline-registration', label: 'Patient Registration' },
      { page: 'appointments', label: 'Appointments' },
    ],
  },
  { id: 'clinical', label: 'Clinical', items: [{ page: 'consultations', label: 'Consultations' }] },
  {
    id: 'pharmacy',
    label: 'Pharmacy',
    items: [
      { page: 'dispensing', label: 'Dispensing' },
      { page: 'inventory', label: 'Inventory' },
      { page: 'offline-inventory', label: 'Medicine Inventory' },
      { page: 'thermal-receipt', label: 'Thermal Receipt' },
    ],
  },
  {
    id: 'finance',
    label: 'Finance',
    items: [
      { page: 'accounting', label: 'Income & expenses' },
      { page: 'qarz-ledger', label: 'Qarz Ledger' },
    ],
  },
  {
    id: 'admin',
    label: 'Admin',
    ownerOnly: true,
    items: [
      { page: 'admin:account', label: 'My account' },
      { page: 'admin:staff', label: 'Staff directory' },
      { page: 'admin:staff-logins', label: 'Staff logins' },
      { page: 'admin:demo', label: 'Demo logins' },
      { page: 'admin:settings', label: 'Clinic settings' },
      { page: 'admin:backups', label: 'Database backups' },
      { page: 'admin:activity', label: 'Activity log' },
    ],
  },
];

interface TopNavProps {
  page: string;
  go: (page: string) => void;
  isOwner: boolean;
  userName: string;
  lowStockCount?: number;
  lang: Language;
  onChangeLang: (lang: Language) => void;
  onSignOut: () => void;
  onOpenShortcuts?: () => void;
  onOpenAssistant?: () => void;
}

const LANG_OPTIONS: Array<{ code: Language; label: string }> = [
  { code: 'en', label: 'EN' },
  { code: 'ps', label: 'پښتو' },
  { code: 'fa', label: 'دری' },
];

export function TopNav({
  page,
  go,
  isOwner,
  userName,
  lowStockCount = 0,
  lang,
  onChangeLang,
  onSignOut,
  onOpenShortcuts,
  onOpenAssistant,
}: TopNavProps) {
  const [openId, setOpenId] = useState<string | null>(null);
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpenId(null);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  const choose = (p: string) => {
    setOpenId(null);
    go(p);
  };

  return (
    <header ref={ref} className="sticky top-0 z-40 border-b border-gold/30 bg-black/95 backdrop-blur">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2">
        <button onClick={() => choose('overview')} className="flex shrink-0 items-center gap-3 pr-2 text-left">
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-linear-to-b from-gold-2 to-gold font-bold text-ink">S</span>
          <span className="hidden leading-tight sm:block">
            <span className="block text-sm font-semibold text-gold">{BRAND.company}</span>
            <span className="block text-[11px] text-muted">{BRAND.product}</span>
          </span>
        </button>

        <nav className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
          {NAV.filter((g) => isOwner || !g.ownerOnly).map((g) => {
            const active = g.page ? page === g.page : g.items?.some((i) => i.page === page);
            const base = `inline-flex shrink-0 items-center gap-1 rounded-md px-3 py-2 text-sm transition ${
              active ? 'bg-gold/15 text-gold' : 'text-cream/80 hover:bg-gold/10 hover:text-gold'
            }`;
            if (g.page) {
              return (
                <button key={g.id} className={base} onClick={() => choose(g.page!)}>
                  {g.label}
                </button>
              );
            }
            const isOpen = openId === g.id;
            const showPharmacyBadge = g.id === 'pharmacy' && lowStockCount > 0;
            return (
              <div key={g.id} className="relative">
                <button className={base} onClick={() => setOpenId(isOpen ? null : g.id)} aria-expanded={isOpen}>
                  {g.label}
                  {showPharmacyBadge && (
                    <span
                      aria-label={`${lowStockCount} low-stock alerts`}
                      title={`${lowStockCount} low-stock ${lowStockCount === 1 ? 'item' : 'items'}`}
                      className="ml-0.5 inline-flex min-w-5 items-center justify-center rounded-full border border-danger/60 bg-danger/20 px-1.5 text-[11px] font-semibold leading-4 text-danger"
                    >
                      {lowStockCount}
                    </span>
                  )}
                  <ChevronDown size={14} className={`transition ${isOpen ? 'rotate-180' : ''}`} />
                </button>
                {isOpen && (
                  <div className="absolute left-0 top-full z-50 mt-1 min-w-52 overflow-hidden rounded-lg border border-gold/40 bg-forest shadow-2xl">
                    {g.items?.map((i) => (
                      <button
                        key={i.page}
                        onClick={() => choose(i.page)}
                        className={`flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-sm transition ${
                          page === i.page ? 'bg-gold/15 text-gold' : 'text-cream/85 hover:bg-gold/10 hover:text-gold'
                        }`}
                      >
                        <span>{i.label}</span>
                        {i.page === 'inventory' && lowStockCount > 0 && (
                          <span className="rounded-full border border-danger/60 bg-danger/20 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-danger">
                            {lowStockCount} low
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        <div className="ms-auto flex shrink-0 items-center gap-2.5">
          <div
            role="group"
            aria-label="Language"
            className="inline-flex items-center rounded-md border border-line bg-forest/70 p-0.5"
          >
            <Globe size={13} className="mx-1.5 hidden text-muted sm:block" />
            {LANG_OPTIONS.map((opt) => (
              <button
                key={opt.code}
                type="button"
                onClick={() => onChangeLang(opt.code)}
                aria-pressed={lang === opt.code}
                className={`whitespace-nowrap rounded px-2 py-1 text-xs font-medium transition ${
                  lang === opt.code ? 'bg-gold/20 text-gold' : 'text-muted hover:text-cream'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <span className="hidden text-end text-xs md:block">
            <span className="block text-cream">{userName}</span>
            <span className="block text-muted">{isOwner ? 'Owner' : 'Demo / staff'}</span>
          </span>
          {onOpenAssistant && (
            <button
              type="button"
              onClick={onOpenAssistant}
              title="Ask Product Specialist"
              aria-label="Ask Product Specialist"
              className="inline-flex items-center gap-1.5 rounded-md border border-gold/45 bg-gold/10 px-2.5 py-2 text-sm text-gold transition hover:border-gold hover:bg-gold/20"
            >
              <MessageSquareText size={14} />
              <span className="hidden text-xs font-medium lg:inline">Product Guide</span>
            </button>
          )}
          {onOpenShortcuts && (
            <button
              type="button"
              onClick={onOpenShortcuts}
              title="Keyboard shortcuts (?)"
              aria-label="Keyboard shortcuts"
              className="inline-flex items-center gap-1 rounded-md border border-line px-2.5 py-2 text-sm text-muted hover:border-gold hover:text-gold"
            >
              <Keyboard size={14} />
              <span className="hidden font-mono text-xs lg:inline">?</span>
            </button>
          )}
          <button
            onClick={onSignOut}
            className="inline-flex items-center gap-1 rounded-md border border-line px-3 py-2 text-sm text-cream hover:border-gold hover:text-gold"
          >
            <LogOut size={14} /> Sign out
          </button>
        </div>
      </div>
    </header>
  );
}
