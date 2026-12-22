import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  BarChart3,
  CalendarClock,
  FileSpreadsheet,
  Search,
  Settings,
} from 'lucide-react';
import type {
  ActiveTab,
  ConfirmState,
  Customer,
  EntryType,
  Firm,
  LedgerEntry,
  LedgerMeta,
  LedgerState,
  Loan,
  LoanFormState,
  LoanSegment,
  LoanStatus,
  PageRoute,
  PaymentMode,
  ReportTab,
  Vehicle,
} from './types';
import {
  clearCloudCache,
  type CloudMetaSummary,
  deleteCloudBackup,
  getCloudMeta,
  restoreLedgerFromCloud,
  signInWithGoogle,
  signOutGoogle,
  syncLedgerToCloud,
  updateCloudAutoBackup,
} from './lib/cloud';
import { entriesCSV, importCSV, loansCSV } from './lib/csv';
import { auth, testConnection } from './lib/firebase';
import { fillReminder, resolveFirmTemplate } from './lib/documents';
import { computeAll, computeKpis, getExpiryAlerts, matchesSearch } from './lib/finance';
import {
  canDial,
  daysBetween,
  fmtDate,
  fmtDateTime,
  inr,
  monthLabel,
  phoneDigits,
  roundMoney,
  todayISO,
  toISO,
  uid,
  waLink,
} from './lib/format';
import {
  appendAudit,
  assignEntriesWithReceipts,
  DRAFT_KEY,
  emptyState,
  formatLoanNo,
  hasSamples,
  loadInitial,
  maxLoanNumber,
  maxReceiptNumber,
  nextAvailableLoanNo,
  persistBook,
  readLedger,
  realData,
  THEME_KEY,
} from './lib/storage';
import { CustomerDetail } from './components/CustomerDetail';
import { LoanDetail } from './components/LoanDetail';
import { LoanForm, makeBlankForm } from './components/LoanForm';
import {
  ConfirmModal,
  DocumentModal,
  EntryModal,
  ForeclosureModal,
  MessageModal,
} from './components/Modals';
import { PinLockScreen } from './components/PinLock';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { ReportsView } from './components/ReportsView';
import { SettingsView } from './components/SettingsView';
import { copyText, downloadFile, FirmFilter, KpiTile, RcPlate, StatusText, TableWrap } from './components/ui';

type ActiveModal =
  | { kind: 'entry'; loanId: string; type: EntryType }
  | { kind: 'foreclosure'; loanId: string }
  | { kind: 'receipt'; entryId: string }
  | { kind: 'noc'; loanId: string }
  | { kind: 'msg'; title: string; text: string }
  | null;

interface ToastState {
  message: string;
  onUndo?: () => void;
}

function initialTheme(): 'light' | 'dark' {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export default function App() {
  const [today, setToday] = useState(() => todayISO());
  const [boot] = useState(() => loadInitial(todayISO()));
  const [state, setState] = useState<LedgerState>(boot.state);
  const [meta, setMeta] = useState<LedgerMeta>(boot.meta);
  const [theme, setTheme] = useState<'light' | 'dark'>(initialTheme);
  const [locked, setLocked] = useState(() => Boolean(boot.state.settings.pinHash));

  const [tab, setTab] = useState<ActiveTab>('today');
  const [page, setPage] = useState<PageRoute>(null);
  const [firmFilter, setFirmFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | LoanStatus>('all');
  const [upcomingDays, setUpcomingDays] = useState<3 | 7>(7);
  const [search, setSearch] = useState('');
  const [loanSeg, setLoanSeg] = useState<LoanSegment>('schedule');
  const [reportTab, setReportTab] = useState<ReportTab>('firms');

  const [formInitial, setFormInitial] = useState<LoanFormState | null>(null);
  const [modal, setModal] = useState<ActiveModal>(null);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimer = useRef<number | null>(null);

  // Google Cloud backup state
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [cloudMeta, setCloudMeta] = useState<CloudMetaSummary | null>(null);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const lastAutoSyncedAt = useRef<string>('');
  const stateRef = useRef<LedgerState>(state);
  const metaRef = useRef<LedgerMeta>(meta);
  stateRef.current = state;
  metaRef.current = meta;

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  // Keep `today` fresh if the tab stays open past midnight
  useEffect(() => {
    const interval = window.setInterval(() => {
      const now = todayISO();
      setToday((prev) => (prev === now ? prev : now));
    }, 60_000);
    return () => window.clearInterval(interval);
  }, []);

  // Validate Firestore connectivity once and subscribe to Google auth state
  useEffect(() => {
    void testConnection();
    const unsub = onAuthStateChanged(auth, (user) => {
      setCloudUser(user);
      setAuthReady(true);
      if (!user) {
        setCloudMeta(null);
        setCloudError(null);
        clearCloudCache();
        return;
      }
      void (async () => {
        try {
          const summary = await getCloudMeta(user.uid);
          setCloudMeta(summary);
          setCloudError(null);
          if (summary?.ledgerUpdatedAt) {
            lastAutoSyncedAt.current = summary.ledgerUpdatedAt;
          }
          if (summary?.updatedAtIso) {
            setMeta((m) => {
              const next: LedgerMeta = {
                ...m,
                lastCloudBackupAt: summary.updatedAtIso,
              };
              persistBook(stateRef.current, next);
              return next;
            });
          }
        } catch (err) {
          console.error('Failed to load cloud backup summary:', err);
        }
      })();
    });
    return unsub;
  }, []);

  const showToast = useCallback((message: string, onUndo?: () => void) => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    setToast({ message, onUndo });
    toastTimer.current = window.setTimeout(
      () => setToast(null),
      onUndo ? 8000 : 4000,
    );
  }, []);

  const commit = useCallback(
    (updater: (prev: LedgerState) => LedgerState, nextMetaOverride?: LedgerMeta) => {
      setState((prev) => {
        const next: LedgerState = {
          ...updater(prev),
          updatedAt: new Date().toISOString(),
        };
        const targetMeta = nextMetaOverride ?? meta;
        const ok = persistBook(next, targetMeta);
        setMeta((m) => ({
          ...(nextMetaOverride ?? m),
          saveFailed: !ok,
        }));
        return next;
      });
    },
    [meta],
  );

  const views = useMemo(() => computeAll(state, today), [state, today]);
  const viewById = useMemo(() => new Map(views.map((v) => [v.loan.id, v])), [views]);

  const getCustomer = useCallback(
    (id: string): Customer =>
      state.customers.find((c) => c.id === id) ?? {
        id,
        name: 'Unknown customer',
        phone: '',
        idType: 'Aadhaar',
        idLast4: '',
        address: '',
        guarantorName: '',
        guarantorPhone: '',
        guarantorAddress: '',
        documentNotes: '',
        createdAt: '',
      },
    [state.customers],
  );

  const getFirm = useCallback(
    (id: string): Firm => state.firms.find((f) => f.id === id) ?? state.firms[0],
    [state.firms],
  );

  const existingReceiptNos = useMemo(
    () =>
      new Set(
        state.entries
          .filter((e) => e.receiptNo)
          .map((e) => e.receiptNo!.trim().toUpperCase()),
      ),
    [state.entries],
  );

  const staffOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const name of state.settings.staffList ?? []) {
      const t = name.trim();
      if (t && !seen.has(t.toLowerCase())) {
        seen.add(t.toLowerCase());
        list.push(t);
      }
    }
    for (const e of state.entries) {
      const t = (e.collectedBy ?? '').trim();
      if (t && !seen.has(t.toLowerCase())) {
        seen.add(t.toLowerCase());
        list.push(t);
      }
    }
    return list;
  }, [state.settings.staffList, state.entries]);

  const samplesPresent = hasSamples(state);
  const realCount = useMemo(() => realData(state), [state]);
  const hasDraft = useMemo(() => {
    try {
      return Boolean(localStorage.getItem(DRAFT_KEY));
    } catch {
      return false;
    }
  }, [page, state]);

  const latestBackupAt = useMemo(() => {
    const localAt = meta.lastBackupAt ?? '';
    const cloudAt = meta.lastCloudBackupAt ?? '';
    if (localAt && cloudAt) return localAt >= cloudAt ? localAt : cloudAt;
    return localAt || cloudAt || null;
  }, [meta.lastBackupAt, meta.lastCloudBackupAt]);

  const backupReminderDays = state.settings.backupReminderDays ?? 7;
  const showBackupNudge = useMemo(() => {
    if (realCount.loans.length === 0) return false;
    if (meta.backupDismissedAt) {
      const dismissedMs = Date.parse(meta.backupDismissedAt);
      if (Number.isFinite(dismissedMs) && Date.now() - dismissedMs < 86_400_000) {
        return false;
      }
    }
    if (!latestBackupAt) return true;
    const lastBackupDay = toISO(new Date(latestBackupAt));
    return daysBetween(lastBackupDay, today) >= backupReminderDays;
  }, [realCount.loans.length, meta.backupDismissedAt, latestBackupAt, today, backupReminderDays]);

  const saveStatusText = meta.saveFailed
    ? 'Not saving in browser — download a backup'
    : realCount.loans.length === 0
      ? 'Saved locally in this browser'
      : !latestBackupAt
        ? 'No backup yet'
        : state.updatedAt > latestBackupAt
          ? `Changed since backup of ${fmtDateTime(latestBackupAt)}`
          : meta.lastCloudBackupAt && (!meta.lastBackupAt || meta.lastCloudBackupAt >= meta.lastBackupAt)
            ? `Backed up to Google Cloud ${fmtDateTime(meta.lastCloudBackupAt)}`
            : `Backed up ${fmtDateTime(latestBackupAt)}`;

  const friendlyCloudError = (err: unknown): string => {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('popup-closed-by-user') || msg.includes('cancelled-popup-request')) {
      return 'Google sign-in was cancelled.';
    }
    if (msg.includes('popup-blocked')) {
      return 'Pop-up was blocked by the browser. Please allow pop-ups and try again.';
    }
    if (msg.includes('Quota exceeded')) {
      return 'Google Cloud daily free quota reached. It resets tomorrow at midnight Pacific time.';
    }
    if (msg.includes('Missing or insufficient permissions')) {
      return 'Permission denied. Make sure you are signed in with a verified Google account.';
    }
    return 'Google Cloud request failed. Please check your connection and try again.';
  };

  const runCloudSync = useCallback(
    async (user: User, targetState: LedgerState, autoBackupFlag: boolean, silent = false) => {
      setCloudBusy(true);
      if (!silent) setCloudError(null);
      try {
        const summary = await syncLedgerToCloud(user.uid, targetState, autoBackupFlag);
        lastAutoSyncedAt.current = summary.ledgerUpdatedAt;
        setCloudMeta(summary);
        setMeta((m) => {
          const next: LedgerMeta = {
            ...m,
            lastCloudBackupAt: summary.updatedAtIso,
            backupDismissedAt: null,
          };
          persistBook(stateRef.current, next);
          return next;
        });
        if (!silent) {
          showToast(
            `Google Cloud backup saved · ${summary.loansCount} real loan${summary.loansCount === 1 ? '' : 's'}`,
          );
        }
      } catch (err) {
        const text = friendlyCloudError(err);
        setCloudError(text);
        if (!silent) showToast(text);
      } finally {
        setCloudBusy(false);
      }
    },
    [showToast],
  );

  // Debounced incremental auto-backup when signed in and enabled
  useEffect(() => {
    if (!authReady || !cloudUser || !meta.autoCloudBackup || cloudBusy) return;
    if (realCount.loans.length === 0) return;
    if (state.updatedAt === lastAutoSyncedAt.current) return;

    const timer = window.setTimeout(() => {
      void runCloudSync(cloudUser, stateRef.current, Boolean(metaRef.current.autoCloudBackup), true);
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [authReady, cloudUser, meta.autoCloudBackup, realCount.loans.length, state.updatedAt, cloudBusy, runCloudSync]);

  const handleGoogleSignIn = async () => {
    setCloudBusy(true);
    setCloudError(null);
    try {
      const user = await signInWithGoogle();
      setCloudUser(user);
      const summary = await getCloudMeta(user.uid);
      setCloudMeta(summary);
      if (summary?.ledgerUpdatedAt) {
        lastAutoSyncedAt.current = summary.ledgerUpdatedAt;
      }
      if (summary?.updatedAtIso) {
        setMeta((m) => {
          const next: LedgerMeta = { ...m, lastCloudBackupAt: summary.updatedAtIso };
          persistBook(stateRef.current, next);
          return next;
        });
      }
      showToast(`Signed in as ${user.email || user.displayName || 'Google user'}`);
    } catch (err) {
      setCloudError(friendlyCloudError(err));
    } finally {
      setCloudBusy(false);
    }
  };

  const handleGoogleSignOut = async () => {
    setCloudBusy(true);
    setCloudError(null);
    try {
      await signOutGoogle();
      setCloudUser(null);
      setCloudMeta(null);
      showToast('Signed out of Google Cloud');
    } catch (err) {
      setCloudError(friendlyCloudError(err));
    } finally {
      setCloudBusy(false);
    }
  };

  const handleCloudBackup = () => {
    if (!cloudUser) return;
    void runCloudSync(cloudUser, state, Boolean(meta.autoCloudBackup), false);
  };

  const handleToggleAutoCloudBackup = (enabled: boolean) => {
    const nextMeta: LedgerMeta = { ...meta, autoCloudBackup: enabled };
    const ok = persistBook(state, nextMeta);
    setMeta({ ...nextMeta, saveFailed: !ok });
    if (cloudUser && cloudMeta) {
      void updateCloudAutoBackup(cloudUser.uid, enabled).catch((err) => {
        setCloudError(friendlyCloudError(err));
      });
    }
    showToast(enabled ? 'Auto-backup turned on' : 'Auto-backup turned off');
  };

  const handleCloudRestore = async () => {
    if (!cloudUser) return;
    setCloudBusy(true);
    setCloudError(null);
    try {
      const restored = await restoreLedgerFromCloud(cloudUser.uid);
      if (!restored) {
        setCloudMeta(null);
        showToast('No cloud backup found for this Google account.');
        return;
      }
      setCloudMeta(restored.meta);
      const mine = realData(state);
      const applyRestore = () => {
        const prevState = stateRef.current;
        const prevMeta = metaRef.current;
        const nextMeta: LedgerMeta = {
          ...prevMeta,
          lastCloudBackupAt: restored.meta.updatedAtIso ?? new Date().toISOString(),
          backupDismissedAt: null,
        };
        lastAutoSyncedAt.current = restored.state.updatedAt;
        commit(
          () => ({
            ...restored.state,
            auditLog: appendAudit(
              restored.state,
              'Cloud backup restored',
              `${restored.state.loans.length} loans`,
            ),
          }),
          nextMeta,
        );
        setPage(null);
        showToast(`Restored ${restored.state.loans.length} loans from Google Cloud`, () => {
          commit(() => prevState, prevMeta);
        });
      };

      if (mine.loans.length > 0 || mine.entries.length > 0) {
        const older = restored.state.updatedAt < state.updatedAt;
        setConfirmState({
          title: 'Replace the book with your Google Cloud backup?',
          message:
            `In this browser: ${mine.loans.length} loans, ${mine.entries.length} entries (changed ${fmtDateTime(state.updatedAt)})\n` +
            `In Google Cloud: ${restored.state.loans.length} loans, ${restored.state.entries.length} entries (changed ${fmtDateTime(restored.state.updatedAt)})\n\n` +
            (older
              ? 'The cloud backup is OLDER than what is currently in this browser.'
              : 'The cloud backup is newer than what is currently in this browser.'),
          confirmLabel: 'Replace with cloud backup',
          danger: older,
          onConfirm: applyRestore,
        });
      } else {
        applyRestore();
      }
    } catch (err) {
      setCloudError(friendlyCloudError(err));
    } finally {
      setCloudBusy(false);
    }
  };

  const handleCloudDelete = () => {
    if (!cloudUser) return;
    setConfirmState({
      title: 'Delete your Google Cloud backup?',
      message:
        'This permanently deletes the cloud copy of your loans, customers, and entries from Google Cloud. Data saved in this browser will NOT be deleted.',
      confirmLabel: 'Delete cloud backup',
      danger: true,
      onConfirm: () => {
        void (async () => {
          setCloudBusy(true);
          setCloudError(null);
          try {
            await deleteCloudBackup(cloudUser.uid);
            setCloudMeta(null);
            lastAutoSyncedAt.current = '';
            setMeta((m) => {
              const next: LedgerMeta = { ...m, lastCloudBackupAt: null };
              persistBook(stateRef.current, next);
              return next;
            });
            showToast('Google Cloud backup deleted');
          } catch (err) {
            setCloudError(friendlyCloudError(err));
          } finally {
            setCloudBusy(false);
          }
        })();
      },
    });
  };

  const openNewLoan = () => {
    const nowToday = todayISO();
    setToday(nowToday);
    let draft: Partial<LoanFormState> | null = null;
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (raw) draft = JSON.parse(raw) as Partial<LoanFormState>;
    } catch {
      draft = null;
    }
    const base = makeBlankForm(firmFilter === 'all' ? 'f1' : firmFilter, nowToday);
    setFormInitial(draft ? { ...base, ...draft, editId: '' } : base);
    setPage({ kind: 'form' });
    window.scrollTo(0, 0);
    if (draft) showToast('Draft restored');
  };

  const openEditLoan = (loanId: string) => {
    const loan = state.loans.find((l) => l.id === loanId);
    if (!loan) return;
    const customer = getCustomer(loan.customerId);
    setFormInitial({
      ...makeBlankForm(loan.firmId, todayISO()),
      editId: loan.id,
      firmId: loan.firmId,
      name: customer.name,
      phone: customer.phone,
      idType: customer.idType,
      idLast4: customer.idLast4,
      address: customer.address,
      guarantorName: customer.guarantorName,
      guarantorPhone: customer.guarantorPhone,
      guarantorAddress: customer.guarantorAddress,
      documentNotes: customer.documentNotes,
      makeModel: loan.vehicle.makeModel,
      rcNumber: loan.vehicle.rcNumber,
      chassisNumber: loan.vehicle.chassisNumber,
      engineNumber: loan.vehicle.engineNumber,
      dealerName: loan.vehicle.dealerName,
      hypothecation: loan.vehicle.hypothecation,
      insuranceExpiry: fmtDate(loan.vehicle.insuranceExpiry),
      permitExpiry: fmtDate(loan.vehicle.permitExpiry),
      fitnessExpiry: fmtDate(loan.vehicle.fitnessExpiry),
      form35Issued: Boolean(loan.vehicle.form35Issued),
      form35Date: fmtDate(loan.vehicle.form35Date),
      rcReceived: Boolean(loan.vehicle.rcReceived),
      nokVerified: Boolean(loan.vehicle.nokVerified),
      vehiclePrice: String(loan.vehiclePrice),
      downPayment: String(loan.downPayment),
      processingFeePct: String(loan.processingFeePct),
      rate: String(loan.rate),
      tenureMonths: String(loan.tenureMonths),
      method: loan.method,
      sanctionDate: fmtDate(loan.sanctionDate),
      firstEmiDate: fmtDate(loan.firstEmiDate),
      graceDays: String(loan.graceDays),
      lateFeeType: loan.lateFeeType,
      lateFeeValue: String(loan.lateFeeValue),
      bounceCharge: String(loan.bounceCharge),
      notes: loan.notes,
    });
    setPage({ kind: 'form', editId: loan.id });
    window.scrollTo(0, 0);
  };

  const handleRenewLoan = (loanId: string) => {
    const loan = state.loans.find((l) => l.id === loanId);
    if (!loan) return;
    const customer = getCustomer(loan.customerId);
    const nowToday = todayISO();
    setToday(nowToday);
    setFormInitial({
      ...makeBlankForm(loan.firmId, nowToday),
      editId: '',
      firmId: loan.firmId,
      name: customer.name,
      phone: customer.phone,
      idType: customer.idType,
      idLast4: customer.idLast4,
      address: customer.address,
      guarantorName: customer.guarantorName,
      guarantorPhone: customer.guarantorPhone,
      guarantorAddress: customer.guarantorAddress,
      documentNotes: customer.documentNotes,
      makeModel: loan.vehicle.makeModel,
      rcNumber: loan.vehicle.rcNumber,
      chassisNumber: loan.vehicle.chassisNumber,
      engineNumber: loan.vehicle.engineNumber,
      dealerName: loan.vehicle.dealerName,
      hypothecation: 'marked',
      insuranceExpiry: fmtDate(loan.vehicle.insuranceExpiry),
      permitExpiry: fmtDate(loan.vehicle.permitExpiry),
      fitnessExpiry: fmtDate(loan.vehicle.fitnessExpiry),
      notes: `Renewed / top-up from ${loan.loanNo}`,
    });
    setPage({ kind: 'form' });
    window.scrollTo(0, 0);
    showToast(`Pre-filled renewal from ${loan.loanNo}`);
  };

  const markReminded = useCallback(
    (loanId: string) => {
      const now = new Date().toISOString();
      commit((s) => ({
        ...s,
        loans: s.loans.map((l) =>
          l.id === loanId ? { ...l, lastReminderSentAt: now } : l,
        ),
      }));
    },
    [commit],
  );

  const handleUpdateCompliance = (loanId: string, patch: Partial<Vehicle>) => {
    const loan = state.loans.find((l) => l.id === loanId);
    if (!loan) return;
    commit((s) => ({
      ...s,
      loans: s.loans.map((l) =>
        l.id === loanId ? { ...l, vehicle: { ...l.vehicle, ...patch } } : l,
      ),
      auditLog: appendAudit(s, 'Compliance updated', `${loan.loanNo}`),
    }));
    showToast('Checklist updated');
  };

  const handleSaveLoan = (payload: {
    editId?: string;
    customer: Omit<Customer, 'id' | 'createdAt' | 'sample'>;
    loan: Omit<Loan, 'id' | 'loanNo' | 'customerId' | 'createdAt' | 'seized'>;
    paidEntries: Array<Omit<LedgerEntry, 'id' | 'createdAt' | 'loanId'>>;
  }) => {
    if (payload.editId) {
      const id = payload.editId;
      commit((s) => {
        const old = s.loans.find((l) => l.id === id);
        if (!old) return s;
        return {
          ...s,
          loans: s.loans.map((l) => (l.id === id ? { ...l, ...payload.loan } : l)),
          customers: s.customers.map((c) =>
            c.id === old.customerId ? { ...c, ...payload.customer } : c,
          ),
          auditLog: appendAudit(s, 'Loan edited', `${old.loanNo} · ${payload.customer.name}`),
        };
      });
      setFormInitial(null);
      setPage({ kind: 'loan', id });
      showToast('Loan updated');
      return;
    }

    const now = new Date().toISOString();
    const match = state.customers.find(
      (c) => !c.sample && phoneDigits(c.phone) === payload.customer.phone,
    );
    const createdLoanId = uid('l');
    let createdLoanNo = '';

    commit((s) => {
      const existing = match ? s.customers.find((c) => c.id === match.id) : undefined;
      const customer: Customer = existing
        ? { ...existing, ...payload.customer }
        : { ...payload.customer, id: uid('c'), createdAt: now };

      const no = nextAvailableLoanNo(s);
      createdLoanNo = formatLoanNo(no);

      const newLoan: Loan = {
        ...payload.loan,
        id: createdLoanId,
        loanNo: createdLoanNo,
        customerId: customer.id,
        seized: false,
        createdAt: now,
      };

      const allocated = assignEntriesWithReceipts(
        s,
        payload.paidEntries.map((e) => ({ ...e, loanId: createdLoanId })),
      );

      return {
        ...s,
        customers: existing
          ? s.customers.map((c) => (c.id === customer.id ? customer : c))
          : [...s.customers, customer],
        loans: [...s.loans, newLoan],
        entries: [...s.entries, ...allocated.entries],
        settings: {
          ...s.settings,
          nextLoanNo: no + 1,
          nextReceiptNo: allocated.nextReceiptNo,
        },
        auditLog: appendAudit(s, 'Loan created', `${createdLoanNo} · ${customer.name}`),
      };
    });

    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {
      // ignore
    }
    setFormInitial(null);
    setLoanSeg('schedule');
    setPage({ kind: 'loan', id: createdLoanId });
    window.scrollTo(0, 0);
    showToast(
      `${createdLoanNo} created${payload.paidEntries.length ? ` · ${payload.paidEntries.length} EMIs marked paid` : ''}${match ? ` · added to ${match.name}` : ''}`,
    );
  };

  const handleSaveEntry = (entry: Omit<LedgerEntry, 'id' | 'createdAt'>) => {
    const loanNo = state.loans.find((l) => l.id === entry.loanId)?.loanNo ?? '';
    let createdEntry: LedgerEntry | undefined;
    commit((s) => {
      const allocated = assignEntriesWithReceipts(s, [entry]);
      createdEntry = allocated.entries[0];
      const action =
        entry.type === 'payment'
          ? 'Payment recorded'
          : entry.type === 'charge'
            ? 'Charge added'
            : 'Waiver added';
      const detail = [
        loanNo,
        inr(entry.amount),
        createdEntry?.receiptNo ?? '',
        entry.collectedBy ? `by ${entry.collectedBy}` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      return {
        ...s,
        entries: [...s.entries, ...allocated.entries],
        settings: { ...s.settings, nextReceiptNo: allocated.nextReceiptNo },
        auditLog: appendAudit(s, action, detail),
      };
    });

    if (entry.type === 'payment' && createdEntry) {
      setModal({ kind: 'receipt', entryId: createdEntry.id });
      showToast(`Payment of ${inr(entry.amount)} saved · ${createdEntry.receiptNo}`);
    } else {
      setModal(null);
      showToast(entry.type === 'charge' ? 'Charge added' : 'Waiver added');
    }
  };

  const handleCloseForeclosure = (
    loanId: string,
    payload: {
      paidAmount: number;
      rebate: number;
      mode: PaymentMode;
      collectedBy?: string;
      note: string;
    },
  ) => {
    const view = viewById.get(loanId);
    if (!view) return;
    const nowToday = todayISO();
    setToday(nowToday);
    const items: Array<Omit<LedgerEntry, 'id' | 'createdAt'>> = [];
    if (payload.paidAmount > 0) {
      items.push({
        loanId,
        date: nowToday,
        type: 'payment',
        amount: payload.paidAmount,
        mode: payload.mode,
        ...(payload.collectedBy ? { collectedBy: payload.collectedBy } : {}),
        note: payload.note,
      });
    }
    if (payload.rebate > 0) {
      items.push({
        loanId,
        date: nowToday,
        type: 'waiver',
        amount: payload.rebate,
        note: 'Foreclosure rebate',
      });
    }
    let paymentEntryId = '';
    commit((s) => {
      const allocated = assignEntriesWithReceipts(s, items);
      paymentEntryId = allocated.entries.find((e) => e.type === 'payment')?.id ?? '';
      return {
        ...s,
        entries: [...s.entries, ...allocated.entries],
        settings: { ...s.settings, nextReceiptNo: allocated.nextReceiptNo },
        auditLog: appendAudit(
          s,
          'Loan foreclosed',
          `${view.loan.loanNo} · paid ${inr(payload.paidAmount)}${payload.rebate > 0 ? `, rebate ${inr(payload.rebate)}` : ''}`,
        ),
      };
    });
    if (paymentEntryId) {
      setModal({ kind: 'receipt', entryId: paymentEntryId });
      showToast(`${view.loan.loanNo} foreclosed at ${inr(payload.paidAmount)}`);
    } else {
      setModal(null);
      showToast(`${view.loan.loanNo} closed`);
    }
  };

  /** Surgical Undo: only re-adds the removed entry without clobbering newer changes. */
  const handleDeleteEntry = (entryId: string) => {
    const entry = state.entries.find((e) => e.id === entryId);
    if (!entry) return;
    const loanNo = state.loans.find((l) => l.id === entry.loanId)?.loanNo ?? '';
    commit((s) => ({
      ...s,
      entries: s.entries.filter((e) => e.id !== entryId),
      auditLog: appendAudit(
        s,
        'Entry deleted',
        `${loanNo} · ${entry.type} ${inr(entry.amount)}${entry.receiptNo ? ` (${entry.receiptNo})` : ''}`,
      ),
    }));
    showToast('Entry deleted', () => {
      commit((s) =>
        s.entries.some((e) => e.id === entry.id)
          ? s
          : {
              ...s,
              entries: [...s.entries, entry],
              auditLog: appendAudit(s, 'Entry restored (undo)', `${loanNo} · ${inr(entry.amount)}`),
            },
      );
    });
  };

  const handleToggleSeize = (loanId: string) => {
    const loan = state.loans.find((l) => l.id === loanId);
    if (!loan) return;
    const nowToday = todayISO();
    setToday(nowToday);
    commit((s) => ({
      ...s,
      loans: s.loans.map((l) =>
        l.id === loanId
          ? { ...l, seized: !loan.seized, seizedOn: loan.seized ? undefined : nowToday }
          : l,
      ),
      auditLog: appendAudit(
        s,
        loan.seized ? 'Vehicle released' : 'Marked NPA / seized',
        loan.loanNo,
      ),
    }));
    showToast(loan.seized ? 'Vehicle released' : 'Marked as NPA / seized');
  };

  const handleSettle = (loanId: string) => {
    const view = viewById.get(loanId);
    if (!view || view.outstanding <= 0) return;
    setConfirmState({
      title: `Settle and close ${view.loan.loanNo}?`,
      message: `The remaining ${inr(view.outstanding)} will be written off as a settlement waiver.`,
      confirmLabel: 'Settle and close',
      onConfirm: () => {
        const nowToday = todayISO();
        setToday(nowToday);
        let addedId = '';
        commit((s) => {
          const allocated = assignEntriesWithReceipts(s, [
            {
              loanId,
              date: nowToday,
              type: 'waiver',
              amount: view.outstanding,
              note: 'Settlement on closure',
            },
          ]);
          addedId = allocated.entries[0]?.id ?? '';
          return {
            ...s,
            entries: [...s.entries, ...allocated.entries],
            settings: { ...s.settings, nextReceiptNo: allocated.nextReceiptNo },
            auditLog: appendAudit(
              s,
              'Loan settled',
              `${view.loan.loanNo} · waiver ${inr(view.outstanding)}`,
            ),
          };
        });
        showToast('Loan settled and closed', () => {
          if (!addedId) return;
          commit((s) => ({
            ...s,
            entries: s.entries.filter((e) => e.id !== addedId),
          }));
        });
      },
    });
  };

  /** Surgical Undo: restores only the deleted loan, its entries, and its customer if missing. */
  const handleDeleteLoan = (loanId: string) => {
    const loan = state.loans.find((l) => l.id === loanId);
    if (!loan) return;
    const deletedEntries = state.entries.filter((e) => e.loanId === loanId);
    const deletedCustomer = state.customers.find((c) => c.id === loan.customerId);

    setConfirmState({
      title: `Delete loan ${loan.loanNo}?`,
      message: 'This removes the loan, its EMI schedule, and all linked payment entries.',
      confirmLabel: 'Delete loan',
      danger: true,
      onConfirm: () => {
        commit((s) => {
          const loans = s.loans.filter((l) => l.id !== loanId);
          return {
            ...s,
            loans,
            entries: s.entries.filter((e) => e.loanId !== loanId),
            customers: loans.some((l) => l.customerId === loan.customerId)
              ? s.customers
              : s.customers.filter((c) => c.id !== loan.customerId),
            auditLog: appendAudit(
              s,
              'Loan deleted',
              `${loan.loanNo}${deletedCustomer ? ` · ${deletedCustomer.name}` : ''}`,
            ),
          };
        });
        setPage(null);
        setTab('loans');
        showToast(`${loan.loanNo} deleted`, () => {
          commit((s) => ({
            ...s,
            customers:
              deletedCustomer && !s.customers.some((c) => c.id === deletedCustomer.id)
                ? [...s.customers, deletedCustomer]
                : s.customers,
            loans: s.loans.some((l) => l.id === loan.id) ? s.loans : [...s.loans, loan],
            entries: [
              ...s.entries,
              ...deletedEntries.filter((de) => !s.entries.some((e) => e.id === de.id)),
            ],
            auditLog: appendAudit(s, 'Loan restored (undo)', loan.loanNo),
          }));
        });
      },
    });
  };

  /** Keeps nextLoanNo/nextReceiptNo strictly above any existing real numbers. */
  const handleClearSamples = () => {
    const sampleCustomers = state.customers.filter((c) => c.sample);
    const sampleLoans = state.loans.filter((l) => l.sample);
    const sampleEntries = state.entries.filter((e) => e.sample);

    commit((s) => {
      const real = realData(s);
      return {
        ...real,
        settings: {
          ...real.settings,
          nextLoanNo: Math.max(maxLoanNumber(real.loans) + 1, real.loans.length + 1),
          nextReceiptNo: Math.max(maxReceiptNumber(real.entries) + 1, 1),
        },
        auditLog: appendAudit(s, 'Examples cleared', `${sampleLoans.length} sample loans removed`),
      };
    });
    setPage(null);
    showToast('Examples cleared', () => {
      commit((s) => {
        const customers = [
          ...s.customers,
          ...sampleCustomers.filter((sc) => !s.customers.some((c) => c.id === sc.id)),
        ];
        const loans = [
          ...s.loans,
          ...sampleLoans.filter((sl) => !s.loans.some((l) => l.id === sl.id)),
        ];
        const entries = [
          ...s.entries,
          ...sampleEntries.filter((se) => !s.entries.some((e) => e.id === se.id)),
        ];
        return {
          ...s,
          customers,
          loans,
          entries,
          settings: {
            ...s.settings,
            nextLoanNo: Math.max(s.settings.nextLoanNo, maxLoanNumber(loans) + 1),
            nextReceiptNo: Math.max(s.settings.nextReceiptNo, maxReceiptNumber(entries) + 1),
          },
        };
      });
    });
  };

  const handleEraseAll = () => {
    setConfirmState({
      title: 'Erase everything in this browser?',
      message: 'Every loan, customer, and payment stored here will be removed. Download a backup first if you may need them again.',
      confirmLabel: 'Erase everything',
      danger: true,
      onConfirm: () => {
        const snapshot = state;
        commit(() => {
          const fresh = emptyState();
          return { ...fresh, auditLog: appendAudit(fresh, 'Book erased', 'All local records cleared') };
        });
        setPage(null);
        showToast('Everything erased', () => {
          commit(() => snapshot);
        });
      },
    });
  };

  const handleBackup = () => {
    const nowToday = todayISO();
    setToday(nowToday);
    const stamp = nowToday.replace(/-/g, '');
    const real = realData(state);
    downloadFile(
      `autoledger-backup-${stamp}.json`,
      JSON.stringify(real, null, 2),
      'application/json',
    );
    const nextMeta: LedgerMeta = {
      ...meta,
      lastBackupAt: new Date().toISOString(),
      saveFailed: false,
      backupDismissedAt: null,
    };
    const ok = persistBook(state, nextMeta);
    setMeta({ ...nextMeta, saveFailed: !ok });
    showToast(`Backup downloaded · ${real.loans.length} real loans`);
  };

  const handleDismissBackup = () => {
    const nextMeta: LedgerMeta = {
      ...meta,
      backupDismissedAt: new Date().toISOString(),
    };
    const ok = persistBook(state, nextMeta);
    setMeta({ ...nextMeta, saveFailed: !ok });
    showToast('We will remind you tomorrow');
  };

  const handleExportLoans = () => {
    const nowToday = todayISO();
    setToday(nowToday);
    downloadFile(
      `autoledger-loans-${nowToday.replace(/-/g, '')}.csv`,
      '\uFEFF' + loansCSV(realData(state), nowToday),
      'text/csv',
    );
    showToast('Loans CSV downloaded');
  };

  const handleExportEntries = () => {
    const nowToday = todayISO();
    setToday(nowToday);
    downloadFile(
      `autoledger-entries-${nowToday.replace(/-/g, '')}.csv`,
      '\uFEFF' + entriesCSV(realData(state)),
      'text/csv',
    );
    showToast('Ledger entries CSV downloaded');
  };

  const handleRestoreFile = async (file: File) => {
    const text = (await file.text()).replace(/^\uFEFF/, '');
    let parsed: LedgerState | null = null;
    try {
      parsed = readLedger(JSON.parse(text));
    } catch {
      parsed = null;
    }
    if (!parsed) {
      showToast('That file is not a valid AutoLedger backup.');
      return;
    }

    const doRestore = (incoming: LedgerState) => {
      const prevState = state;
      const prevMeta = meta;
      const backupAt = new Date().toISOString();
      const nextMeta: LedgerMeta = {
        ...prevMeta,
        lastBackupAt: backupAt,
        saveFailed: false,
        backupDismissedAt: null,
      };
      commit(
        () => ({
          ...incoming,
          auditLog: appendAudit(incoming, 'Backup restored', `${incoming.loans.length} loans`),
        }),
        nextMeta,
      );
      setPage(null);
      showToast(`Restored ${incoming.loans.length} loans from backup`, () => {
        commit(() => prevState, prevMeta);
      });
    };

    const mine = realData(state);
    if (mine.loans.length > 0 || mine.entries.length > 0) {
      const older = parsed.updatedAt < state.updatedAt;
      setConfirmState({
        title: 'Replace the book in this browser?',
        message:
          `In this browser: ${mine.loans.length} loans, ${mine.entries.length} entries (changed ${fmtDateTime(state.updatedAt)})\n` +
          `In the file: ${parsed.loans.length} loans, ${parsed.entries.length} entries (changed ${fmtDateTime(parsed.updatedAt)})\n\n` +
          (older
            ? 'The file is OLDER than what is currently here.'
            : 'The file is newer than what is currently here.'),
        confirmLabel: 'Replace book',
        danger: older,
        onConfirm: () => doRestore(parsed!),
      });
      return;
    }
    doRestore(parsed);
  };

  const handleImportCsvFile = async (file: File) => {
    const text = (await file.text()).replace(/^\uFEFF/, '');
    const nowToday = todayISO();
    setToday(nowToday);
    try {
      const result = importCSV(text, state, nowToday);
      if (result.added > 0) {
        commit(() => result.state);
      }
      const noun =
        result.kind === 'loans'
          ? `loan${result.added === 1 ? '' : 's'}`
          : `ledger entr${result.added === 1 ? 'y' : 'ies'}`;
      setModal({
        kind: 'msg',
        title: `${result.added} ${noun} added`,
        text: result.skipped.length
          ? `Skipped ${result.skipped.length} row${result.skipped.length === 1 ? '' : 's'}:\n\n${result.skipped.join('\n')}`
          : 'Every row was imported cleanly.',
      });
    } catch {
      showToast('That file could not be read as an AutoLedger CSV.');
    }
  };

  const navItems: Array<[ActiveTab, string, typeof CalendarClock]> = [
    ['today', 'Today', CalendarClock],
    ['loans', 'Loans', FileSpreadsheet],
    ['reports', 'Reports', BarChart3],
    ['settings', 'Settings', Settings],
  ];

  // Today calculations
  const kpis = useMemo(
    () => computeKpis(views, state.entries, firmFilter, today),
    [views, state.entries, firmFilter, today],
  );
  const queue = useMemo(() => {
    const open = views.filter(
      (v) =>
        (firmFilter === 'all' || v.loan.firmId === firmFilter) &&
        (v.status === 'active' || v.status === 'overdue'),
    );
    const dueToday = open.filter((v) => v.dueToday && v.overdueAmount === 0);
    const overdue = open
      .filter((v) => v.overdueAmount > 0)
      .sort((a, b) => b.oldestOverdueDays - a.oldestOverdueDays);
    return [...dueToday, ...overdue];
  }, [views, firmFilter]);

  const upcomingQueue = useMemo(() => {
    return views
      .filter(
        (v) =>
          (firmFilter === 'all' || v.loan.firmId === firmFilter) &&
          (v.status === 'active' || v.status === 'overdue') &&
          !v.dueToday &&
          v.overdueAmount === 0 &&
          Boolean(v.next) &&
          v.next!.dueDate > today &&
          daysBetween(today, v.next!.dueDate) <= upcomingDays,
      )
      .sort((a, b) => a.next!.dueDate.localeCompare(b.next!.dueDate));
  }, [views, firmFilter, today, upcomingDays]);

  const expiryAlerts = useMemo(
    () => getExpiryAlerts(views, firmFilter, today, 30),
    [views, firmFilter, today],
  );

  const isRemindedToday = useCallback(
    (iso?: string) => {
      if (!iso) return false;
      const d = new Date(iso);
      return !Number.isNaN(d.getTime()) && toISO(d) === today;
    },
    [today],
  );

  const unremindedQueue = useMemo(
    () => queue.filter((v) => !isRemindedToday(v.loan.lastReminderSentAt)),
    [queue, isRemindedToday],
  );

  const handleCopyNextReminder = async () => {
    const target = unremindedQueue[0];
    if (!target) {
      showToast('Everyone in today’s queue has already been reminded today');
      return;
    }
    const c = getCustomer(target.loan.customerId);
    const f = getFirm(target.loan.firmId);
    const msg = fillReminder(
      resolveFirmTemplate(f, state.settings.reminderTemplate, false),
      target,
      c,
      f,
      today,
    );
    const ok = await copyText(msg);
    if (ok) {
      markReminded(target.loan.id);
      const remaining = Math.max(0, unremindedQueue.length - 1);
      showToast(
        `Copied reminder for ${c.name}${remaining > 0 ? ` · ${remaining} left` : ' · all done'}`,
      );
    } else {
      showToast('Could not copy');
    }
  };

  // Loans tab filtering
  const filteredLoans = useMemo(
    () =>
      views
        .filter(
          (v) =>
            (firmFilter === 'all' || v.loan.firmId === firmFilter) &&
            (statusFilter === 'all' || v.status === statusFilter) &&
            matchesSearch(search, v.loan, getCustomer(v.loan.customerId)),
        )
        .sort((a, b) => b.loan.sanctionDate.localeCompare(a.loan.sanctionDate)),
    [views, firmFilter, statusFilter, search, getCustomer],
  );

  const activeLoanView = page?.kind === 'loan' ? viewById.get(page.id) : undefined;
  const activeCustomerLoans =
    page?.kind === 'customer'
      ? views.filter((v) => v.loan.customerId === page.id)
      : [];

  if (locked && state.settings.pinHash) {
    return (
      <PinLockScreen
        expectedHash={state.settings.pinHash}
        onUnlock={() => setLocked(false)}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Bar Contract: single row, 3 zones (Wordmark | 4 Nav links | 1 Primary CTA) */}
      <header className="no-print sticky top-0 z-20 bg-[#121212] text-white border-b-2 border-[#ffc61a]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
          <button
            type="button"
            onClick={() => {
              setTab('today');
              setPage(null);
              window.scrollTo(0, 0);
            }}
            className="text-lg font-extrabold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-2.5"
          >
            <span className="inline-flex items-center justify-center w-8 h-7 rounded bg-[#ffc61a] text-[#121212] font-mono font-bold text-xs tracking-wider">
              AL
            </span>
            <span className="hidden sm:inline">AutoLedger India</span>
          </button>

          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-6">
            {navItems.map(([key, label]) => {
              const active = !page && tab === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setTab(key);
                    setPage(null);
                    window.scrollTo(0, 0);
                  }}
                  className={`relative py-2 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active ? 'text-[#ffc61a]' : 'text-neutral-300 hover:text-white'
                  }`}
                >
                  {label}
                  {active && (
                    <span className="absolute left-0 right-0 -bottom-[1px] h-0.5 bg-[#ffc61a]" />
                  )}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={openNewLoan}
            className="px-4 py-2 min-h-[40px] rounded-lg bg-[#ffc61a] text-[#121212] text-sm font-bold hover:brightness-95 transition whitespace-nowrap shrink-0 cursor-pointer"
          >
            + New loan
          </button>
        </div>
      </header>

      <main className="no-print flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 pt-6 pb-24 md:pb-14">
        {page?.kind === 'form' && formInitial ? (
          <LoanForm
            firms={state.firms}
            initial={formInitial}
            isEdit={Boolean(page.editId)}
            onSave={handleSaveLoan}
            onBack={() => {
              if (page.editId) {
                setPage({ kind: 'loan', id: page.editId });
              } else {
                setPage(null);
              }
              setFormInitial(null);
            }}
            onNotify={(msg) => showToast(msg)}
          />
        ) : page?.kind === 'loan' && activeLoanView ? (
          <LoanDetail
            view={activeLoanView}
            customer={getCustomer(activeLoanView.loan.customerId)}
            firm={getFirm(activeLoanView.loan.firmId)}
            reminderTemplate={state.settings.reminderTemplate}
            segment={loanSeg}
            today={today}
            onSegment={setLoanSeg}
            onBack={() => setPage(null)}
            onOpenEntry={(type) => setModal({ kind: 'entry', loanId: activeLoanView.loan.id, type })}
            onOpenReceipt={(entryId) => setModal({ kind: 'receipt', entryId })}
            onOpenNoc={() => setModal({ kind: 'noc', loanId: activeLoanView.loan.id })}
            onOpenForeclosure={() => setModal({ kind: 'foreclosure', loanId: activeLoanView.loan.id })}
            onRenewLoan={() => handleRenewLoan(activeLoanView.loan.id)}
            onMarkReminded={() => markReminded(activeLoanView.loan.id)}
            onUpdateCompliance={(patch) => handleUpdateCompliance(activeLoanView.loan.id, patch)}
            onDeleteEntry={handleDeleteEntry}
            onToggleSeize={() => handleToggleSeize(activeLoanView.loan.id)}
            onSettle={() => handleSettle(activeLoanView.loan.id)}
            onOpenCustomer={() =>
              setPage({
                kind: 'customer',
                id: activeLoanView.loan.customerId,
                fromLoanId: activeLoanView.loan.id,
              })
            }
            onEditLoan={() => openEditLoan(activeLoanView.loan.id)}
            onDeleteLoan={() => handleDeleteLoan(activeLoanView.loan.id)}
          />
        ) : page?.kind === 'customer' ? (
          <CustomerDetail
            customer={getCustomer(page.id)}
            loans={activeCustomerLoans}
            firms={state.firms}
            onBack={() =>
              setPage(page.fromLoanId ? { kind: 'loan', id: page.fromLoanId } : null)
            }
            onOpenLoan={(id) => {
              setLoanSeg('schedule');
              setPage({ kind: 'loan', id });
            }}
            onSaveProfile={(updated) => {
              commit((s) => ({
                ...s,
                customers: s.customers.map((c) =>
                  c.id === page.id ? { ...c, ...updated } : c,
                ),
              }));
              showToast('Profile saved');
            }}
          />
        ) : tab === 'today' ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Today</h1>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                  {fmtDate(today)} · {saveStatusText}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <PWAInstallButton compact />
                <FirmFilter firms={state.firms} value={firmFilter} onChange={setFirmFilter} />
              </div>
            </div>

            {samplesPresent && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-neutral-400 dark:border-neutral-600 bg-white dark:bg-[#171719] px-4 py-3 text-sm">
                <span className="text-neutral-600 dark:text-neutral-300">
                  Loans marked as Example demonstrate the ledger and are excluded from backups and CSV exports.
                </span>
                <button
                  type="button"
                  onClick={handleClearSamples}
                  className="px-3.5 py-1.5 min-h-[38px] rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer whitespace-nowrap"
                >
                  Clear examples
                </button>
              </div>
            )}

            {showBackupNudge && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#ffc61a] bg-[#fff8dc] dark:bg-[#2a2308] px-4 py-3 text-sm">
                <span className="text-[#3b3000] dark:text-[#ffe082]">
                  {latestBackupAt
                    ? `Your last backup was on ${fmtDateTime(latestBackupAt)}. Save a fresh copy to stay safe.`
                    : `You have ${realCount.loans.length} real loan${realCount.loans.length === 1 ? '' : 's'} with no backup yet.`}
                </span>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleDismissBackup}
                    className="px-3 py-1.5 min-h-[38px] rounded-lg border border-neutral-400/60 dark:border-neutral-600 text-xs font-semibold hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer whitespace-nowrap"
                  >
                    Remind tomorrow
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (cloudUser) {
                        handleCloudBackup();
                      } else {
                        setTab('settings');
                        setPage(null);
                      }
                    }}
                    disabled={cloudBusy}
                    className="px-3 py-1.5 min-h-[38px] rounded-lg border border-neutral-400/60 dark:border-neutral-600 text-xs font-semibold hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer whitespace-nowrap disabled:opacity-60"
                  >
                    {cloudUser ? 'Cloud backup' : 'Set up Google Cloud'}
                  </button>
                  <button
                    type="button"
                    onClick={handleBackup}
                    className="px-3.5 py-1.5 min-h-[38px] rounded-lg bg-[#121212] text-white dark:bg-[#ffc61a] dark:text-[#121212] text-xs font-semibold hover:opacity-90 cursor-pointer whitespace-nowrap"
                  >
                    Backup file
                  </button>
                </div>
              </div>
            )}

            {hasDraft && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#171719] px-4 py-3 text-sm">
                <span className="text-neutral-600 dark:text-neutral-300">
                  You have an unfinished new loan saved as a draft.
                </span>
                <button
                  type="button"
                  onClick={openNewLoan}
                  className="px-3.5 py-1.5 min-h-[38px] rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer whitespace-nowrap"
                >
                  Resume draft
                </button>
              </div>
            )}

            <section className="grid grid-cols-2 md:grid-cols-3 gap-3">
              <KpiTile
                label="Collected this month"
                value={inr(kpis.collectedThisMonth)}
                sub={monthLabel(today.slice(0, 7))}
                tone="hero"
              />
              <KpiTile
                label="Overdue amount"
                value={inr(kpis.overdueAmount)}
                sub={`${kpis.overdueLoans} loan${kpis.overdueLoans === 1 ? '' : 's'}${kpis.seizedLoans ? ` · incl. ${kpis.seizedLoans} seized` : ''}`}
                tone={kpis.overdueAmount > 0 ? 'danger' : 'default'}
              />
              <KpiTile
                label="Active loans"
                value={String(kpis.activeLoans)}
                sub={kpis.seizedLoans ? `${kpis.seizedLoans} NPA / seized` : undefined}
              />
              <KpiTile label="Principal disbursed" value={inr(kpis.principalDisbursed)} />
              <KpiTile label="Interest receivable" value={inr(kpis.interestReceivable)} />
              <KpiTile
                label="Pending EMIs"
                value={String(kpis.pendingEmis)}
                sub={`${inr(kpis.pendingAmount)} to collect`}
              />
            </section>

            <section className="space-y-3 pt-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <h2 className="text-lg font-bold tracking-tight">Collection queue</h2>
                  <span className="text-sm text-neutral-500 dark:text-neutral-400 font-mono">
                    {queue.length}
                  </span>
                </div>
                {queue.length > 0 && (
                  <button
                    type="button"
                    onClick={handleCopyNextReminder}
                    className="px-3 py-1.5 min-h-[36px] rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#171719] text-xs font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer whitespace-nowrap"
                  >
                    {unremindedQueue.length > 0
                      ? `Copy next reminder (${unremindedQueue.length} left)`
                      : 'All reminded today'}
                  </button>
                )}
              </div>

              {queue.length > 0 ? (
                <div className="space-y-2.5">
                  {queue.map((v) => {
                    const c = getCustomer(v.loan.customerId);
                    const f = getFirm(v.loan.firmId);
                    const late = v.overdueAmount > 0;
                    const dueAmt = late
                      ? roundMoney(v.overdueAmount + v.chargesDue)
                      : v.next
                        ? roundMoney(v.next.amount - v.next.paid)
                        : 0;
                    const msg = fillReminder(
                      resolveFirmTemplate(f, state.settings.reminderTemplate, false),
                      v,
                      c,
                      f,
                      today,
                    );
                    const remindedToday = isRemindedToday(v.loan.lastReminderSentAt);
                    return (
                      <article
                        key={v.loan.id}
                        className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171719] p-4 flex flex-col gap-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <button
                            type="button"
                            onClick={() => {
                              setLoanSeg('schedule');
                              setPage({ kind: 'loan', id: v.loan.id });
                            }}
                            className="text-left cursor-pointer space-y-1 min-w-0"
                          >
                            <div className="text-base font-bold text-[#121212] dark:text-white hover:underline">
                              {c.name}
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                              <RcPlate value={v.loan.vehicle.rcNumber} />
                              <span className="font-mono">{v.loan.loanNo}</span>
                              <span aria-hidden="true">·</span>
                              <span>{f.name}</span>
                              {v.loan.lastReminderSentAt && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className={remindedToday ? 'text-[#0b6b3a] dark:text-[#5fd08f] font-medium' : ''}>
                                    {remindedToday
                                      ? 'Reminded today'
                                      : `Reminded ${fmtDate(toISO(new Date(v.loan.lastReminderSentAt)))}`}
                                  </span>
                                </>
                              )}
                            </div>
                          </button>

                          <div className="sm:text-right">
                            <div
                              className={`text-lg font-bold font-mono tabular-nums ${
                                late ? 'text-[#b3261e] dark:text-[#ff8a7a]' : ''
                              }`}
                            >
                              {inr(dueAmt)}
                            </div>
                            <div
                              className={`text-xs ${
                                late
                                  ? 'text-[#b3261e] dark:text-[#ff8a7a] font-medium'
                                  : 'text-neutral-500 dark:text-neutral-400'
                              }`}
                            >
                              {late
                                ? `${v.overdueCount} EMI${v.overdueCount === 1 ? '' : 's'} · ${v.oldestOverdueDays} days late`
                                : 'Due today'}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-neutral-100 dark:border-neutral-800">
                          {canDial(c.phone) ? (
                            <>
                              <a
                                href={`tel:+91${phoneDigits(c.phone)}`}
                                className="px-3 py-1.5 min-h-[38px] inline-flex items-center rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 whitespace-nowrap"
                              >
                                Call
                              </a>
                              <a
                                href={waLink(c.phone, msg)}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() => markReminded(v.loan.id)}
                                className="px-3 py-1.5 min-h-[38px] inline-flex items-center rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 whitespace-nowrap"
                              >
                                WhatsApp
                              </a>
                            </>
                          ) : (
                            <span className="text-xs text-neutral-500">No phone number</span>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              const ok = await copyText(msg);
                              if (ok) markReminded(v.loan.id);
                              showToast(ok ? 'Reminder copied' : 'Could not copy');
                            }}
                            className="px-3 py-1.5 min-h-[38px] rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer whitespace-nowrap"
                          >
                            Copy reminder
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setModal({ kind: 'entry', loanId: v.loan.id, type: 'payment' })
                            }
                            className="ml-auto px-3.5 py-1.5 min-h-[38px] rounded-lg bg-[#121212] text-white dark:bg-[#ffc61a] dark:text-[#121212] text-xs font-semibold hover:opacity-90 cursor-pointer whitespace-nowrap"
                          >
                            Record payment
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#171719] p-10 text-center text-sm text-neutral-500">
                  Nothing is due today and nothing is overdue
                  {firmFilter === 'all' ? '' : ' for this firm'}.
                </div>
              )}
            </section>

            <section className="space-y-3 pt-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <h2 className="text-lg font-bold tracking-tight">Due soon</h2>
                  <span className="text-sm text-neutral-500 dark:text-neutral-400 font-mono">
                    {upcomingQueue.length}
                  </span>
                </div>
                <div
                  role="group"
                  aria-label="Upcoming window"
                  className="inline-flex p-0.5 rounded-lg bg-neutral-200/70 dark:bg-neutral-800/80"
                >
                  {([3, 7] as const).map((days) => (
                    <button
                      key={days}
                      type="button"
                      onClick={() => setUpcomingDays(days)}
                      aria-pressed={upcomingDays === days}
                      className={`px-3 py-1.5 min-h-[32px] text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                        upcomingDays === days
                          ? 'bg-white dark:bg-neutral-950 text-[#121212] dark:text-white shadow-xs'
                          : 'text-neutral-600 dark:text-neutral-300 hover:text-[#121212] dark:hover:text-white'
                      }`}
                    >
                      Next {days} days
                    </button>
                  ))}
                </div>
              </div>

              {upcomingQueue.length > 0 ? (
                <div className="space-y-2.5">
                  {upcomingQueue.map((v) => {
                    const c = getCustomer(v.loan.customerId);
                    const f = getFirm(v.loan.firmId);
                    const next = v.next!;
                    const daysLeft = daysBetween(today, next.dueDate);
                    const dueAmt = roundMoney(next.amount - next.paid);
                    const msg = fillReminder(
                      resolveFirmTemplate(f, state.settings.reminderTemplate, true),
                      v,
                      c,
                      f,
                      today,
                      { upcoming: true },
                    );
                    const remindedToday = isRemindedToday(v.loan.lastReminderSentAt);
                    return (
                      <article
                        key={v.loan.id}
                        className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171719] p-4 flex flex-col gap-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <button
                            type="button"
                            onClick={() => {
                              setLoanSeg('schedule');
                              setPage({ kind: 'loan', id: v.loan.id });
                            }}
                            className="text-left cursor-pointer space-y-1 min-w-0"
                          >
                            <div className="text-base font-bold text-[#121212] dark:text-white hover:underline">
                              {c.name}
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                              <RcPlate value={v.loan.vehicle.rcNumber} />
                              <span className="font-mono">{v.loan.loanNo}</span>
                              <span aria-hidden="true">·</span>
                              <span>{f.name}</span>
                              {v.loan.lastReminderSentAt && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className={remindedToday ? 'text-[#0b6b3a] dark:text-[#5fd08f] font-medium' : ''}>
                                    {remindedToday
                                      ? 'Reminded today'
                                      : `Reminded ${fmtDate(toISO(new Date(v.loan.lastReminderSentAt)))}`}
                                  </span>
                                </>
                              )}
                            </div>
                          </button>

                          <div className="sm:text-right">
                            <div className="text-lg font-bold font-mono tabular-nums">{inr(dueAmt)}</div>
                            <div className="text-xs text-neutral-500 dark:text-neutral-400">
                              Due {fmtDate(next.dueDate)} · in {daysLeft} day{daysLeft === 1 ? '' : 's'}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-neutral-100 dark:border-neutral-800">
                          {canDial(c.phone) ? (
                            <>
                              <a
                                href={`tel:+91${phoneDigits(c.phone)}`}
                                className="px-3 py-1.5 min-h-[38px] inline-flex items-center rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 whitespace-nowrap"
                              >
                                Call
                              </a>
                              <a
                                href={waLink(c.phone, msg)}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() => markReminded(v.loan.id)}
                                className="px-3 py-1.5 min-h-[38px] inline-flex items-center rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 whitespace-nowrap"
                              >
                                WhatsApp
                              </a>
                            </>
                          ) : (
                            <span className="text-xs text-neutral-500">No phone number</span>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              const ok = await copyText(msg);
                              if (ok) markReminded(v.loan.id);
                              showToast(ok ? 'Upcoming reminder copied' : 'Could not copy');
                            }}
                            className="px-3 py-1.5 min-h-[38px] rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer whitespace-nowrap"
                          >
                            Copy reminder
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setModal({ kind: 'entry', loanId: v.loan.id, type: 'payment' })
                            }
                            className="ml-auto px-3.5 py-1.5 min-h-[38px] rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer whitespace-nowrap"
                          >
                            Record payment
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#171719] p-6 text-center text-sm text-neutral-500">
                  No EMIs coming due in the next {upcomingDays} days
                  {firmFilter === 'all' ? '' : ' for this firm'}.
                </div>
              )}
            </section>

            {expiryAlerts.length > 0 && (
              <section className="space-y-3 pt-2">
                <div className="flex items-baseline gap-2">
                  <h2 className="text-lg font-bold tracking-tight">Document expiry alerts</h2>
                  <span className="text-sm text-neutral-500 dark:text-neutral-400 font-mono">
                    {expiryAlerts.length}
                  </span>
                </div>
                <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171719] divide-y divide-neutral-200 dark:divide-neutral-800">
                  {expiryAlerts.map((alert) => {
                    const c = getCustomer(alert.customerId);
                    const f = getFirm(alert.firmId);
                    const expired = alert.daysLeft < 0;
                    return (
                      <button
                        key={`${alert.loanId}-${alert.docType}`}
                        type="button"
                        onClick={() => {
                          setLoanSeg('details');
                          setPage({ kind: 'loan', id: alert.loanId });
                        }}
                        className="w-full text-left px-4 py-3 flex flex-wrap items-center justify-between gap-2 hover:bg-neutral-50 dark:hover:bg-neutral-900/60 cursor-pointer"
                      >
                        <div className="flex flex-wrap items-center gap-2 text-sm min-w-0">
                          <span className="font-semibold">{c.name}</span>
                          <RcPlate value={alert.rcNumber} />
                          <span className="text-xs text-neutral-500 dark:text-neutral-400">
                            {alert.loanNo} · {f.name}
                          </span>
                        </div>
                        <div
                          className={`text-xs font-semibold tabular-nums whitespace-nowrap ${
                            expired
                              ? 'text-[#b3261e] dark:text-[#ff8a7a]'
                              : 'text-[#8a6100] dark:text-[#ffc61a]'
                          }`}
                        >
                          {alert.docType} {expired ? `expired ${Math.abs(alert.daysLeft)}d ago` : `due in ${alert.daysLeft}d`} ({fmtDate(alert.expiryDate)})
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        ) : tab === 'loans' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Loans</h1>
              <button
                type="button"
                onClick={handleExportLoans}
                className="px-4 py-2 min-h-[40px] rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#171719] text-sm font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer whitespace-nowrap"
              >
                Export CSV
              </button>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search loans"
                placeholder="Search name, phone, RC, chassis, engine or loan no."
                className="w-full min-h-[46px] pl-10 pr-4 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#171719] text-sm placeholder:text-neutral-400 focus:border-[#121212] dark:focus:border-[#ffc61a] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <FirmFilter firms={state.firms} value={firmFilter} onChange={setFirmFilter} />
              <div
                role="group"
                aria-label="Filter by status"
                className="inline-flex flex-wrap gap-1 p-1 rounded-lg bg-neutral-200/70 dark:bg-neutral-800/80"
              >
                {(
                  [
                    ['all', 'All'],
                    ['active', 'Active'],
                    ['overdue', 'Overdue'],
                    ['closed', 'Closed'],
                    ['seized', 'NPA / Seized'],
                  ] as const
                ).map(([s, label]) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setStatusFilter(s)}
                    aria-pressed={statusFilter === s}
                    className={`px-3 py-2 min-h-[38px] text-sm font-medium rounded-md whitespace-nowrap cursor-pointer transition-colors ${
                      statusFilter === s
                        ? 'bg-white dark:bg-neutral-950 text-[#121212] dark:text-white shadow-xs'
                        : 'text-neutral-600 dark:text-neutral-300 hover:text-[#121212] dark:hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              {filteredLoans.length} loan{filteredLoans.length === 1 ? '' : 's'}
            </p>

            {filteredLoans.length > 0 ? (
              <TableWrap>
                <table className="w-full text-sm border-collapse min-w-[820px]">
                  <thead>
                    <tr className="border-b border-neutral-200 dark:border-neutral-800 text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                      <th className="py-3 px-4 text-left">Loan</th>
                      <th className="py-3 px-4 text-left">Customer</th>
                      <th className="py-3 px-4 text-left">Vehicle</th>
                      <th className="py-3 px-4 text-left">Firm</th>
                      <th className="py-3 px-4 text-right">EMI</th>
                      <th className="py-3 px-4 text-right">Outstanding</th>
                      <th className="py-3 px-4 text-right">Overdue</th>
                      <th className="py-3 px-4 text-left">Next due</th>
                      <th className="py-3 px-4 text-right"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                    {filteredLoans.map((v) => {
                      const c = getCustomer(v.loan.customerId);
                      return (
                        <tr
                          key={v.loan.id}
                          onClick={() => {
                            setLoanSeg('schedule');
                            setPage({ kind: 'loan', id: v.loan.id });
                          }}
                          className="cursor-pointer hover:bg-neutral-50 dark:hover:bg-neutral-900/60"
                        >
                          <td className="py-3 px-4">
                            <div className="font-mono font-semibold text-xs">{v.loan.loanNo}</div>
                            <StatusText status={v.status} sample={v.loan.sample} />
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-semibold">{c.name}</div>
                            <div className="text-xs text-neutral-500 dark:text-neutral-400 font-mono">
                              {c.phone}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <RcPlate value={v.loan.vehicle.rcNumber} />
                            <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                              {v.loan.vehicle.makeModel}
                            </div>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            {getFirm(v.loan.firmId).name}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                            {inr(v.terms.emi)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                            {inr(v.outstanding)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                            {v.overdueAmount > 0 ? (
                              <span className="text-[#b3261e] dark:text-[#ff8a7a] font-semibold">
                                {inr(v.overdueAmount)}
                              </span>
                            ) : (
                              '-'
                            )}
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">
                            {v.next ? fmtDate(v.next.dueDate) : '-'}
                          </td>
                          <td
                            className="py-3 px-4 text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {v.status !== 'closed' && (
                              <button
                                type="button"
                                onClick={() =>
                                  setModal({ kind: 'entry', loanId: v.loan.id, type: 'payment' })
                                }
                                className="px-3 py-1.5 min-h-[36px] rounded-lg bg-[#121212] text-white dark:bg-[#ffc61a] dark:text-[#121212] text-xs font-semibold hover:opacity-90 cursor-pointer whitespace-nowrap"
                              >
                                Record payment
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableWrap>
            ) : (
              <div className="rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#171719] p-10 text-center space-y-3">
                <p className="text-sm text-neutral-500">
                  {views.length > 0
                    ? 'No loan matches this search and these filters.'
                    : 'No loans yet. Add your first vehicle loan to get started.'}
                </p>
                {views.length === 0 && (
                  <button
                    type="button"
                    onClick={openNewLoan}
                    className="px-4 py-2 min-h-[40px] rounded-lg bg-[#ffc61a] text-[#121212] text-sm font-bold cursor-pointer"
                  >
                    + New loan
                  </button>
                )}
              </div>
            )}
          </div>
        ) : tab === 'reports' ? (
          <ReportsView
            state={state}
            views={views}
            reportTab={reportTab}
            firmFilter={firmFilter}
            today={today}
            onReportTab={setReportTab}
            onFirmFilter={setFirmFilter}
            onOpenLoan={(id) => {
              setLoanSeg('schedule');
              setPage({ kind: 'loan', id });
            }}
            onOpenNoc={(loanId) => setModal({ kind: 'noc', loanId })}
            getCustomer={getCustomer}
            getFirm={getFirm}
          />
        ) : (
          <SettingsView
            state={state}
            meta={meta}
            theme={theme}
            onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            onBackup={handleBackup}
            onRestoreFile={handleRestoreFile}
            onExportLoans={handleExportLoans}
            onExportEntries={handleExportEntries}
            onImportCsvFile={handleImportCsvFile}
            onSaveFirms={(firms) => {
              commit((s) => ({
                ...s,
                firms,
                auditLog: appendAudit(s, 'Firms updated', firms.map((f) => f.name).join(', ')),
              }));
              showToast('Firms saved');
            }}
            onSaveReminder={(reminderTemplate) => {
              commit((s) => ({
                ...s,
                settings: { ...s.settings, reminderTemplate },
                auditLog: appendAudit(s, 'Reminder template updated', 'Default English template'),
              }));
              showToast('Reminder message saved');
            }}
            onSaveBackupDays={(backupReminderDays) => {
              commit((s) => ({
                ...s,
                settings: { ...s.settings, backupReminderDays },
              }));
              showToast(`Backup reminder set to every ${backupReminderDays} day${backupReminderDays === 1 ? '' : 's'}`);
            }}
            onSaveStaffList={(staffList) => {
              commit((s) => ({
                ...s,
                settings: { ...s.settings, staffList },
                auditLog: appendAudit(s, 'Staff list updated', staffList.join(', ') || 'Cleared'),
              }));
              showToast('Staff list saved');
            }}
            onSetPinHash={(pinHash) => {
              commit((s) => {
                const nextSettings = { ...s.settings };
                if (pinHash) nextSettings.pinHash = pinHash;
                else delete nextSettings.pinHash;
                return {
                  ...s,
                  settings: nextSettings,
                  auditLog: appendAudit(
                    s,
                    pinHash ? 'PIN lock updated' : 'PIN lock disabled',
                    'Device security',
                  ),
                };
              });
              if (!pinHash) setLocked(false);
            }}
            onLockNow={() => setLocked(true)}
            onClearSamples={handleClearSamples}
            onEraseAll={handleEraseAll}
            cloudUser={cloudUser}
            authReady={authReady}
            cloudMeta={cloudMeta}
            cloudBusy={cloudBusy}
            cloudError={cloudError}
            onGoogleSignIn={handleGoogleSignIn}
            onGoogleSignOut={handleGoogleSignOut}
            onCloudBackup={handleCloudBackup}
            onCloudRestore={handleCloudRestore}
            onCloudDelete={handleCloudDelete}
            onToggleAutoCloudBackup={handleToggleAutoCloudBackup}
          />
        )}
      </main>

      {/* Mobile bottom tab bar */}
      <nav
        aria-label="Mobile navigation"
        className="no-print md:hidden fixed left-0 right-0 bottom-0 z-30 bg-[#121212] border-t-2 border-[#ffc61a] flex pb-[env(safe-area-inset-bottom)]"
      >
        {navItems.map(([key, label, Icon]) => {
          const active = !page && tab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => {
                setTab(key);
                setPage(null);
                window.scrollTo(0, 0);
              }}
              className={`flex-1 min-h-[56px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold cursor-pointer ${
                active ? 'bg-[#ffc61a] text-[#121212]' : 'text-neutral-300'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Modals */}
      {modal?.kind === 'entry' && viewById.get(modal.loanId) && (
        <EntryModal
          view={viewById.get(modal.loanId)!}
          customer={getCustomer(viewById.get(modal.loanId)!.loan.customerId)}
          initialType={modal.type}
          existingReceiptNos={existingReceiptNos}
          staffOptions={staffOptions}
          onSave={handleSaveEntry}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.kind === 'foreclosure' && viewById.get(modal.loanId) && (
        <ForeclosureModal
          view={viewById.get(modal.loanId)!}
          customer={getCustomer(viewById.get(modal.loanId)!.loan.customerId)}
          firm={getFirm(viewById.get(modal.loanId)!.loan.firmId)}
          today={today}
          staffOptions={staffOptions}
          onCopy={async (t) => {
            const ok = await copyText(t);
            showToast(ok ? 'Foreclosure quote copied' : 'Could not copy');
          }}
          onCloseLoan={(payload) => handleCloseForeclosure(modal.loanId, payload)}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.kind === 'receipt' && (() => {
        const entry = state.entries.find((e) => e.id === modal.entryId);
        const view = entry ? viewById.get(entry.loanId) : undefined;
        if (!entry || !view) return null;
        const bal =
          view.ledger.find((row) => row.entryId === entry.id)?.balance ?? view.outstanding;
        return (
          <DocumentModal
            kind="receipt"
            entry={entry}
            view={view}
            customer={getCustomer(view.loan.customerId)}
            firm={getFirm(view.loan.firmId)}
            balanceAfter={bal}
            today={today}
            onCopy={async (t) => {
              const ok = await copyText(t);
              showToast(ok ? 'Copied' : 'Could not copy');
            }}
            onClose={() => setModal(null)}
          />
        );
      })()}

      {modal?.kind === 'noc' && viewById.get(modal.loanId) && (
        <DocumentModal
          kind="noc"
          view={viewById.get(modal.loanId)!}
          customer={getCustomer(viewById.get(modal.loanId)!.loan.customerId)}
          firm={getFirm(viewById.get(modal.loanId)!.loan.firmId)}
          today={today}
          onCopy={async (t) => {
            const ok = await copyText(t);
            showToast(ok ? 'Copied' : 'Could not copy');
          }}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.kind === 'msg' && (
        <MessageModal
          title={modal.title}
          text={modal.text}
          onClose={() => setModal(null)}
        />
      )}

      {confirmState && (
        <ConfirmModal state={confirmState} onClose={() => setConfirmState(null)} />
      )}

      {/* Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="no-print fixed left-1/2 -translate-x-1/2 bottom-20 md:bottom-6 z-60 flex items-center gap-3 rounded-xl bg-[#121212] text-white border border-[#ffc61a] px-4 py-2.5 shadow-lg max-w-[calc(100vw-2rem)] text-sm"
        >
          <span>{toast.message}</span>
          {toast.onUndo && (
            <button
              type="button"
              onClick={() => {
                const fn = toast.onUndo;
                setToast(null);
                fn?.();
              }}
              className="px-3 py-1 rounded-md bg-[#ffc61a] text-[#121212] font-bold text-xs cursor-pointer whitespace-nowrap"
            >
              Undo
            </button>
          )}
        </div>
      )}
      <OfflineIndicator />
    </div>
  );
}
