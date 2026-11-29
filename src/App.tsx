import { useEffect, useState, type ReactNode } from 'react';
import { Analytics } from '@vercel/analytics/react';
import { useAuth } from './lib/auth';
import type { Row } from './lib/types';
import { TopNav } from './components/TopNav';
import { ShortcutsModal } from './components/ShortcutsModal';
import { ProductAssistant } from './components/ProductAssistant';
import { LoginPage } from './pages/LoginPage';
import { OverviewPage } from './pages/OverviewPage';
import { CollectionPage } from './pages/CollectionPage';
import { AccountingPage } from './pages/AccountingPage';
import { AppointmentsPage } from './pages/AppointmentsPage';
import { InventoryPage } from './pages/InventoryPage';
import { AdminPage } from './pages/AdminPage';
import { ActivityPage } from './pages/ActivityPage';
import { PatientProfilePage } from './pages/PatientProfilePage';
import { isEditableElement, matchGlobalShortcut } from './lib/shortcuts';
import { store } from './lib/store';
import { logActivity } from './lib/activity';
import {
  canManageBackups,
  createAndStoreBackup,
  downloadJsonText,
  isDailyBackupDue,
  loadBackupConfig,
} from './lib/backup';
import {
  INVENTORY_CHANGED_EVENT,
  evaluateLowStockAlerts,
  loadLowStockConfig,
} from './lib/lowStockAlerts';
import { MODULES, type ModuleKey } from './modules';
import { BRAND, type Language } from './config/brand';
import PatientRegistration from './components/PatientRegistration';
import QarzLedger from './components/QarzLedger';
import InventoryManager from './components/InventoryManager';
import ThermalReceipt from './components/ThermalReceipt';

interface TokenTarget {
  page: string;
  token: number;
}

// Navigation is plain React state (no URL hash), so it works inside any
// sandboxed frame or preview host.
function renderPage(
  page: string,
  isOwner: boolean,
  patientId: string | null,
  lang: Language,
  openPatient: (row: Row) => void,
  back: () => void,
  newRecordReq: TokenTarget | null,
  focusSearchReq: TokenTarget | null,
  openActivity?: () => void,
): ReactNode {
  if (page === 'patient' && patientId) return <PatientProfilePage patientId={patientId} back={back} />;
  if (page === 'offline-registration') return <PatientRegistration lang={lang} />;
  if (page === 'qarz-ledger') return <QarzLedger lang={lang} />;
  if (page === 'offline-inventory') return <InventoryManager lang={lang} />;
  if (page === 'thermal-receipt') return <ThermalReceipt lang={lang} />;
  if (page.startsWith('admin:')) {
    if (!isOwner) return <OverviewPage />;
    const section = page.split(':')[1];
    if (section === 'activity') return <ActivityPage />;
    return <AdminPage section={section} />;
  }
  if (page === 'accounting') return <AccountingPage />;
  if (page === 'appointments') {
    return (
      <AppointmentsPage
        autoOpenNewToken={newRecordReq?.page === 'appointments' ? newRecordReq.token : undefined}
        focusSearchToken={focusSearchReq?.page === 'appointments' ? focusSearchReq.token : undefined}
      />
    );
  }
  if (page === 'inventory') {
    return (
      <InventoryPage
        autoOpenNewToken={newRecordReq?.page === 'inventory' ? newRecordReq.token : undefined}
        focusSearchToken={focusSearchReq?.page === 'inventory' ? focusSearchReq.token : undefined}
      />
    );
  }
  if (page in MODULES) {
    return (
      <CollectionPage
        mod={MODULES[page as ModuleKey]}
        onOpenPatient={page === 'patients' ? openPatient : undefined}
        autoOpenNewToken={newRecordReq?.page === page ? newRecordReq.token : undefined}
        focusSearchToken={focusSearchReq?.page === page ? focusSearchReq.token : undefined}
      />
    );
  }
  return <OverviewPage onOpenActivity={openActivity} />;
}

export default function App() {
  const { user, loading, signOut } = useAuth();
  const [page, setPage] = useState('overview');
  const [lang, setLang] = useState<Language>('en');
  const [patientId, setPatientId] = useState<string | null>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [lowStockCount, setLowStockCount] = useState(0);
  const [newRecordReq, setNewRecordReq] = useState<TokenTarget | null>(null);
  const [focusSearchReq, setFocusSearchReq] = useState<TokenTarget | null>(null);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'en' ? 'ltr' : 'rtl';
  }, [lang]);

  const navigate = (nextPage: string) => {
    setNewRecordReq(null);
    setFocusSearchReq(null);
    setPatientId(null);
    setPage(nextPage);
  };

  useEffect(() => {
    if (!user) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const action = matchGlobalShortcut(e, isEditableElement(target));
      if (!action) return;

      e.preventDefault();
      if (action.type === 'toggle-help') {
        setShowShortcuts((open) => !open);
        return;
      }

      setShowShortcuts(false);

      if (action.type === 'navigate') {
        navigate(action.page);
        return;
      }

      if (action.type === 'new-record') {
        setPatientId(null);
        setPage(action.page);
        setNewRecordReq((prev) => ({ page: action.page, token: (prev?.token ?? 0) + 1 }));
        return;
      }

      if (action.type === 'focus-search') {
        const existingSearch = document.querySelector<HTMLInputElement>('input[role="searchbox"]');
        if (existingSearch) {
          existingSearch.focus();
          existingSearch.select();
        } else {
          setPatientId(null);
          setPage('patients');
          setFocusSearchReq((prev) => ({ page: 'patients', token: (prev?.token ?? 0) + 1 }));
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user]);

  // Keep Pharmacy low-stock alert badge synced across all modules.
  useEffect(() => {
    if (!user) {
      setLowStockCount(0);
      return;
    }
    let active = true;
    const refreshLowStock = async () => {
      try {
        const [rows, cfg] = await Promise.all([store.list('inventory'), loadLowStockConfig(store)]);
        if (active) {
          setLowStockCount(evaluateLowStockAlerts(rows, cfg).length);
        }
      } catch {
        // Ignore transient read errors
      }
    };

    void refreshLowStock();
    const onChanged = () => void refreshLowStock();
    window.addEventListener(INVENTORY_CHANGED_EVENT, onChanged);
    return () => {
      active = false;
      window.removeEventListener(INVENTORY_CHANGED_EVENT, onChanged);
    };
  }, [user, page]);

  // Automated daily database backup scheduler (owner-only).
  useEffect(() => {
    if (!canManageBackups(user?.role)) return;
    let running = false;

    const checkAndRunDailyBackup = async () => {
      if (running) return;
      running = true;
      try {
        const cfg = await loadBackupConfig(store);
        if (!isDailyBackupDue(cfg)) return;
        const { record, snapshot, jsonText } = await createAndStoreBackup({
          store,
          generatedBy: 'Automated daily schedule',
          trigger: 'daily-auto',
          retentionCount: cfg.retentionCount,
        });
        if (cfg.autoDownload) {
          downloadJsonText(record.filename, jsonText);
        }
        await logActivity(
          'System (Daily Backup)',
          'Backed up',
          'Database',
          `${snapshot.summary.totalRecords} records (${record.filename})`,
        );
      } catch {
        // Silent retry on next scheduled check
      } finally {
        running = false;
      }
    };

    void checkAndRunDailyBackup();
    const timer = window.setInterval(() => {
      void checkAndRunDailyBackup();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [user?.role]);

  if (loading) {
    return <div className="grid min-h-screen place-items-center text-gold">Loading {BRAND.company}…</div>;
  }
  if (!user) {
    return (
      <>
        <LoginPage />
        <ProductAssistant
          open={assistantOpen}
          onOpenChange={setAssistantOpen}
          context={{ currentPage: 'login', storageMode: store.mode }}
        />
      </>
    );
  }

  const isOwner = user.role === 'owner';
  const openPatient = (row: Row) => {
    setPatientId(String(row.id));
    setPage('patient');
  };
  const back = () => navigate('patients');
  const openActivity = isOwner ? () => navigate('admin:activity') : undefined;

  return (
    <div dir={lang === 'en' ? 'ltr' : 'rtl'} className="min-h-screen">
      <TopNav
        page={page}
        go={navigate}
        isOwner={isOwner}
        userName={user.displayName}
        lowStockCount={lowStockCount}
        lang={lang}
        onChangeLang={setLang}
        onOpenAssistant={() => setAssistantOpen((open) => !open)}
        onOpenShortcuts={() => setShowShortcuts(true)}
        onSignOut={() => {
          setShowShortcuts(false);
          navigate('overview');
          signOut();
        }}
      />
      <main className="mx-auto max-w-7xl px-4 py-6">
        <div key={`${page}:${patientId ?? ''}`}>
          {renderPage(page, isOwner, patientId, lang, openPatient, back, newRecordReq, focusSearchReq, openActivity)}
        </div>
      </main>
      <footer className="border-t border-line px-4 py-4 text-center text-xs text-muted">
        {BRAND.company} · Presented by <span className="font-medium text-gold">SYSTECH</span> (SAFI SYSTEMS) ·{' '}
        <button type="button" onClick={() => setShowShortcuts(true)} className="text-muted underline-offset-2 hover:text-gold hover:underline">
          Press ? for keyboard shortcuts
        </button>
      </footer>
      {showShortcuts && <ShortcutsModal onClose={() => setShowShortcuts(false)} />}
      <ProductAssistant
        open={assistantOpen}
        onOpenChange={setAssistantOpen}
        context={{ currentPage: page, userRole: user.role, storageMode: store.mode }}
      />
      <Analytics />
    </div>
  );
}
