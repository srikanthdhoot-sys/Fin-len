import type {
  Customer,
  Firm,
  LedgerEntry,
  LedgerMeta,
  LedgerState,
  Loan,
} from '../types';
import { DEFAULT_REMINDER } from './documents';
import { buildSchedule } from './finance';
import { addDays, addMonths, phoneDigits, uid } from './format';

export const BOOK_KEY = 'autoledger.india.book.v1';
export const DRAFT_KEY = 'autoledger.india.draft.v1';
export const META_KEY = 'autoledger.india.meta.v1';
export const THEME_KEY = 'autoledger.india.theme.v1';

export const DEFAULT_FIRMS: Firm[] = [
  { id: 'f1', name: 'Firm 1', upiId: '', bankDetails: '', phone: '', address: '' },
  { id: 'f2', name: 'Firm 2', upiId: '', bankDetails: '', phone: '', address: '' },
  { id: 'f3', name: 'Firm 3', upiId: '', bankDetails: '', phone: '', address: '' },
];

export function emptyState(): LedgerState {
  return {
    schema: 1,
    firms: DEFAULT_FIRMS.map((f) => ({ ...f })),
    customers: [],
    loans: [],
    entries: [],
    auditLog: [],
    settings: {
      reminderTemplate: DEFAULT_REMINDER,
      nextLoanNo: 1,
      nextReceiptNo: 1,
      staffList: [],
      backupReminderDays: 7,
    },
    updatedAt: new Date().toISOString(),
  };
}

export async function hashPin(pin: string): Promise<string> {
  const data = new TextEncoder().encode(`autoledger-pin:${pin}`);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback deterministic hash for non-HTTPS environments
  let h = 5381;
  for (let i = 0; i < data.length; i++) {
    h = ((h << 5) + h) ^ data[i];
  }
  return `fb_${(h >>> 0).toString(16)}`;
}

export function appendAudit(
  state: LedgerState,
  action: string,
  detail: string,
): LedgerState['auditLog'] {
  const next = [
    {
      id: uid('log'),
      at: new Date().toISOString(),
      action,
      detail,
    },
    ...(state.auditLog ?? []),
  ];
  return next.slice(0, 300);
}

export function extractSeqNumber(code: string | undefined, prefix: string): number {
  if (!code) return 0;
  const match = new RegExp(`^${prefix}-(\\d+)$`, 'i').exec(code.trim());
  return match ? Number.parseInt(match[1], 10) : 0;
}

export function maxLoanNumber(loans: Loan[]): number {
  return loans.reduce((max, l) => Math.max(max, extractSeqNumber(l.loanNo, 'AL')), 0);
}

export function maxReceiptNumber(entries: LedgerEntry[]): number {
  return entries.reduce((max, e) => Math.max(max, extractSeqNumber(e.receiptNo, 'R')), 0);
}

export function nextAvailableLoanNo(state: LedgerState, startFrom?: number): number {
  const taken = new Set(state.loans.map((l) => l.loanNo.trim().toUpperCase()));
  let no = Math.max(1, startFrom ?? state.settings.nextLoanNo, maxLoanNumber(state.loans) + 1);
  while (taken.has(`AL-${String(no).padStart(4, '0')}`)) no += 1;
  return no;
}

export function nextAvailableReceiptNo(
  existing: Set<string>,
  startFrom: number,
): { receiptNo: string; nextNum: number } {
  let num = Math.max(1, startFrom);
  while (existing.has(`R-${String(num).padStart(5, '0')}`)) num += 1;
  const receiptNo = `R-${String(num).padStart(5, '0')}`;
  existing.add(receiptNo);
  return { receiptNo, nextNum: num + 1 };
}

export function formatLoanNo(num: number): string {
  return `AL-${String(num).padStart(4, '0')}`;
}

export function realData(state: LedgerState): LedgerState {
  return {
    ...state,
    customers: state.customers.filter((c) => !c.sample),
    loans: state.loans.filter((l) => !l.sample),
    entries: state.entries.filter((e) => !e.sample),
  };
}

export function hasSamples(state: LedgerState): boolean {
  return state.loans.some((l) => l.sample) || state.customers.some((c) => c.sample);
}

/**
 * Deeply validates and normalizes a loaded ledger object (from localStorage or backup JSON)
 * so malformed fields can never crash rendering.
 */
export function readLedger(value: unknown): LedgerState | null {
  if (!value || typeof value !== 'object') return null;
  const obj = value as Record<string, unknown>;
  if (!Array.isArray(obj.loans) || !Array.isArray(obj.customers) || !Array.isArray(obj.entries)) {
    return null;
  }

  const rawFirms = Array.isArray(obj.firms) ? (obj.firms as Partial<Firm>[]) : [];
  const firms: Firm[] = DEFAULT_FIRMS.map((def) => {
    const match = rawFirms.find((x) => x && x.id === def.id);
    const reminderLang =
      match?.reminderLang === 'hi' || match?.reminderLang === 'custom'
        ? match.reminderLang
        : 'en';
    return {
      id: def.id,
      name: typeof match?.name === 'string' && match.name.trim() ? match.name : def.name,
      upiId: typeof match?.upiId === 'string' ? match.upiId : '',
      bankDetails: typeof match?.bankDetails === 'string' ? match.bankDetails : '',
      phone: typeof match?.phone === 'string' ? match.phone : '',
      address: typeof match?.address === 'string' ? match.address : '',
      reminderLang,
      ...(typeof match?.reminderTemplate === 'string'
        ? { reminderTemplate: match.reminderTemplate }
        : {}),
    };
  });

  const customers: Customer[] = obj.customers
    .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object' && typeof (c as Record<string, unknown>).id === 'string'))
    .map((c) => ({
      id: String(c.id),
      name: typeof c.name === 'string' ? c.name : 'Unknown customer',
      phone: typeof c.phone === 'string' ? c.phone : '',
      idType: c.idType === 'PAN' ? 'PAN' : 'Aadhaar',
      idLast4: typeof c.idLast4 === 'string' ? c.idLast4.slice(-4) : '',
      address: typeof c.address === 'string' ? c.address : '',
      guarantorName: typeof c.guarantorName === 'string' ? c.guarantorName : '',
      guarantorPhone: typeof c.guarantorPhone === 'string' ? c.guarantorPhone : '',
      guarantorAddress: typeof c.guarantorAddress === 'string' ? c.guarantorAddress : '',
      documentNotes: typeof c.documentNotes === 'string' ? c.documentNotes : '',
      createdAt: typeof c.createdAt === 'string' ? c.createdAt : new Date().toISOString(),
      ...(c.sample ? { sample: true } : {}),
    }));

  const loans: Loan[] = obj.loans
    .filter((l): l is Record<string, unknown> => {
      if (!l || typeof l !== 'object') return false;
      const rec = l as Record<string, unknown>;
      return (
        typeof rec.id === 'string' &&
        typeof rec.customerId === 'string' &&
        typeof rec.sanctionDate === 'string' &&
        typeof rec.firstEmiDate === 'string'
      );
    })
    .map((l) => {
      const veh = (l.vehicle && typeof l.vehicle === 'object' ? l.vehicle : {}) as Record<string, unknown>;
      const method = l.method === 'flat' || l.method === 'reducing' ? l.method : 'simple';
      const lateFeeType =
        l.lateFeeType === 'flat' || l.lateFeeType === 'perDay' || l.lateFeeType === 'percent'
          ? l.lateFeeType
          : 'none';
      const hyp = veh.hypothecation === 'marked' || veh.hypothecation === 'released' ? veh.hypothecation : 'pending';
      return {
        id: String(l.id),
        loanNo: typeof l.loanNo === 'string' && l.loanNo.trim() ? l.loanNo : 'AL-0001',
        firmId: firms.some((f) => f.id === l.firmId) ? String(l.firmId) : 'f1',
        customerId: String(l.customerId),
        vehicle: {
          makeModel: typeof veh.makeModel === 'string' ? veh.makeModel : '',
          rcNumber: typeof veh.rcNumber === 'string' ? veh.rcNumber : '',
          chassisNumber: typeof veh.chassisNumber === 'string' ? veh.chassisNumber : '',
          engineNumber: typeof veh.engineNumber === 'string' ? veh.engineNumber : '',
          dealerName: typeof veh.dealerName === 'string' ? veh.dealerName : '',
          hypothecation: hyp,
          ...(typeof veh.insuranceExpiry === 'string' && veh.insuranceExpiry ? { insuranceExpiry: veh.insuranceExpiry } : {}),
          ...(typeof veh.permitExpiry === 'string' && veh.permitExpiry ? { permitExpiry: veh.permitExpiry } : {}),
          ...(typeof veh.fitnessExpiry === 'string' && veh.fitnessExpiry ? { fitnessExpiry: veh.fitnessExpiry } : {}),
          ...(veh.form35Issued ? { form35Issued: true } : {}),
          ...(typeof veh.form35Date === 'string' && veh.form35Date ? { form35Date: veh.form35Date } : {}),
          ...(veh.rcReceived ? { rcReceived: true } : {}),
          ...(veh.nokVerified ? { nokVerified: true } : {}),
        },
        vehiclePrice: Number.isFinite(Number(l.vehiclePrice)) ? Math.max(0, Number(l.vehiclePrice)) : 0,
        downPayment: Number.isFinite(Number(l.downPayment)) ? Math.max(0, Number(l.downPayment)) : 0,
        processingFeePct: Number.isFinite(Number(l.processingFeePct)) ? Math.max(0, Number(l.processingFeePct)) : 0,
        rate: Number.isFinite(Number(l.rate)) ? Math.max(0, Number(l.rate)) : 0,
        tenureMonths: Number.isFinite(Number(l.tenureMonths)) ? Math.max(1, Math.round(Number(l.tenureMonths))) : 12,
        method,
        sanctionDate: String(l.sanctionDate),
        firstEmiDate: String(l.firstEmiDate),
        graceDays: Number.isFinite(Number(l.graceDays)) ? Math.max(0, Math.round(Number(l.graceDays))) : 0,
        lateFeeType,
        lateFeeValue: Number.isFinite(Number(l.lateFeeValue)) ? Math.max(0, Number(l.lateFeeValue)) : 0,
        bounceCharge: Number.isFinite(Number(l.bounceCharge)) ? Math.max(0, Number(l.bounceCharge)) : 0,
        seized: Boolean(l.seized),
        ...(typeof l.seizedOn === 'string' ? { seizedOn: l.seizedOn } : {}),
        ...(typeof l.lastReminderSentAt === 'string' ? { lastReminderSentAt: l.lastReminderSentAt } : {}),
        notes: typeof l.notes === 'string' ? l.notes : '',
        createdAt: typeof l.createdAt === 'string' ? l.createdAt : new Date().toISOString(),
        ...(l.sample ? { sample: true } : {}),
      };
    });

  const entries: LedgerEntry[] = obj.entries
    .filter((e): e is Record<string, unknown> => {
      if (!e || typeof e !== 'object') return false;
      const rec = e as Record<string, unknown>;
      return (
        typeof rec.id === 'string' &&
        typeof rec.loanId === 'string' &&
        typeof rec.date === 'string' &&
        Number.isFinite(Number(rec.amount))
      );
    })
    .map((e) => {
      const type = e.type === 'charge' || e.type === 'waiver' ? e.type : 'payment';
      const mode =
        e.mode === 'UPI' || e.mode === 'Bank Transfer' || e.mode === 'Cheque' ? e.mode : 'Cash';
      const chargeKind = e.chargeKind === 'bounce' || e.chargeKind === 'late' ? e.chargeKind : 'other';
      return {
        id: String(e.id),
        loanId: String(e.loanId),
        date: String(e.date),
        type,
        amount: Math.max(0, Number(e.amount)),
        ...(type === 'payment'
          ? {
              mode,
              ...(typeof e.receiptNo === 'string' && e.receiptNo.trim()
                ? { receiptNo: e.receiptNo.trim() }
                : {}),
              ...(typeof e.collectedBy === 'string' && e.collectedBy.trim()
                ? { collectedBy: e.collectedBy.trim() }
                : {}),
            }
          : {}),
        ...(type === 'charge' ? { chargeKind } : {}),
        note: typeof e.note === 'string' ? e.note : '',
        createdAt: typeof e.createdAt === 'string' ? e.createdAt : new Date().toISOString(),
        ...(e.sample ? { sample: true } : {}),
      };
    });

  const auditLog = Array.isArray(obj.auditLog)
    ? obj.auditLog
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item) => ({
          id: typeof item.id === 'string' ? item.id : uid('log'),
          at: typeof item.at === 'string' ? item.at : new Date().toISOString(),
          action: typeof item.action === 'string' ? item.action : 'Change',
          detail: typeof item.detail === 'string' ? item.detail : '',
        }))
        .slice(0, 300)
    : [];

  const rawSettings = (obj.settings && typeof obj.settings === 'object' ? obj.settings : {}) as Record<string, unknown>;
  const settings = {
    reminderTemplate:
      typeof rawSettings.reminderTemplate === 'string' && rawSettings.reminderTemplate.trim()
        ? rawSettings.reminderTemplate
        : DEFAULT_REMINDER,
    nextLoanNo: Math.max(
      Number.isFinite(Number(rawSettings.nextLoanNo)) ? Number(rawSettings.nextLoanNo) : 1,
      maxLoanNumber(loans) + 1,
      loans.length + 1,
    ),
    nextReceiptNo: Math.max(
      Number.isFinite(Number(rawSettings.nextReceiptNo)) ? Number(rawSettings.nextReceiptNo) : 1,
      maxReceiptNumber(entries) + 1,
      1,
    ),
    staffList: Array.isArray(rawSettings.staffList)
      ? rawSettings.staffList
          .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          .map((x) => x.trim())
      : [],
    ...(typeof rawSettings.pinHash === 'string' && rawSettings.pinHash ? { pinHash: rawSettings.pinHash } : {}),
    backupReminderDays:
      Number.isFinite(Number(rawSettings.backupReminderDays)) && Number(rawSettings.backupReminderDays) >= 1
        ? Math.round(Number(rawSettings.backupReminderDays))
        : 7,
  };

  return {
    schema: 1,
    firms,
    customers,
    loans,
    entries,
    auditLog,
    settings,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : new Date().toISOString(),
  };
}

interface SampleSeed {
  name: string;
  phone: string;
  address: string;
  guarantor: string;
  firm: string;
  model: string;
  rc: string;
  dealer: string;
  price: number;
  down: number;
  rate: number;
  tenure: number;
  method: 'simple' | 'flat' | 'reducing';
  dueOffset: number;
  elapsed: number;
  paid: number;
  partial?: number;
  seized?: boolean;
  bounce?: boolean;
}

const SAMPLES: SampleSeed[] = [
  { name: 'Ramesh Yadav', phone: '9839012345', address: 'Gali 4, Alambagh, Lucknow', guarantor: 'Suresh Yadav', firm: 'f1', model: 'Bajaj RE Compact CNG', rc: 'UP32 KT 4821', dealer: 'Shree Bajaj Autos', price: 285000, down: 60000, rate: 14, tenure: 36, method: 'simple', dueOffset: 3, elapsed: 9, paid: 9 },
  { name: 'Salim Khan', phone: '9792145670', address: 'Chowk Bazaar, Lucknow', guarantor: 'Imran Khan', firm: 'f1', model: 'Piaggio Ape City Plus', rc: 'UP32 LN 0934', dealer: 'Awadh Piaggio', price: 268000, down: 50000, rate: 1.25, tenure: 30, method: 'flat', dueOffset: 0, elapsed: 6, paid: 5 },
  { name: 'Gurpreet Singh', phone: '9814467721', address: 'Model Town, Ludhiana', guarantor: 'Harjit Singh', firm: 'f2', model: 'Mahindra Treo e-rickshaw', rc: 'PB10 HK 7718', dealer: 'Raja Mahindra Electric', price: 342000, down: 80000, rate: 13, tenure: 42, method: 'reducing', dueOffset: 12, elapsed: 12, paid: 10 },
  { name: 'Lakshmi Devi', phone: '9123456708', address: 'Kankarbagh, Patna', guarantor: 'Rajesh Kumar', firm: 'f2', model: 'YC Electric Yatri e-rickshaw', rc: 'BR01 PE 2290', dealer: 'Patna E-Wheels', price: 165000, down: 40000, rate: 15, tenure: 24, method: 'simple', dueOffset: 20, elapsed: 5, paid: 4, partial: 2000 },
  { name: 'Mohd. Irfan', phone: '9935571204', address: 'Shahganj, Agra', guarantor: 'Mohd. Aslam', firm: 'f3', model: 'TVS King Deluxe', rc: 'UP80 FT 6612', dealer: 'Taj TVS Motors', price: 255000, down: 55000, rate: 14.5, tenure: 36, method: 'simple', dueOffset: 8, elapsed: 14, paid: 14 },
  { name: 'Sunita Kumari', phone: '9431120987', address: 'Boring Road, Patna', guarantor: 'Manoj Kumar', firm: 'f3', model: 'Bajaj Maxima Z', rc: 'BR01 GC 5540', dealer: 'Shree Bajaj Autos', price: 310000, down: 70000, rate: 12, tenure: 12, method: 'simple', dueOffset: 25, elapsed: 12, paid: 12 },
  { name: 'Dinesh Paswan', phone: '9304478123', address: 'Station Road, Gaya', guarantor: 'Ramu Paswan', firm: 'f1', model: 'Atul Gem Paxx', rc: 'BR02 AB 1187', dealer: 'Magadh Atul', price: 240000, down: 40000, rate: 16, tenure: 36, method: 'simple', dueOffset: 15, elapsed: 11, paid: 6, seized: true },
  { name: 'Anil Sharma', phone: '9876503321', address: 'Sector 9, Faridabad', guarantor: 'Vinod Sharma', firm: 'f2', model: 'Kinetic Safar Smart e-rickshaw', rc: 'HR29 BC 3406', dealer: 'Green Wheels', price: 158000, down: 30000, rate: 1.5, tenure: 18, method: 'flat', dueOffset: 26, elapsed: 3, paid: 3, bounce: true },
];

const SAMPLE_MODES = ['Cash', 'UPI', 'UPI', 'Bank Transfer', 'Cash', 'Cheque'] as const;

export function sampleState(today: string): LedgerState {
  const state = emptyState();
  const created = new Date().toISOString();
  let receipt = 1;

  SAMPLES.forEach((s, index) => {
    const firstEmiDate = addMonths(addDays(today, -s.dueOffset), -(s.elapsed - 1));
    const customer: Customer = {
      id: `sample-c${index + 1}`,
      name: s.name,
      phone: phoneDigits(s.phone),
      idType: index % 3 === 0 ? 'PAN' : 'Aadhaar',
      idLast4: String(4000 + index * 713).slice(-4),
      address: s.address,
      guarantorName: s.guarantor,
      guarantorPhone: `98${String(1e7 + index * 7654321).slice(0, 8)}`,
      guarantorAddress: s.address,
      documentNotes: 'Photo, Aadhaar copy and RC copy in file',
      createdAt: created,
      sample: true,
    };
    const loan: Loan = {
      id: `sample-l${index + 1}`,
      loanNo: formatLoanNo(index + 1),
      firmId: s.firm,
      customerId: customer.id,
      vehicle: {
        makeModel: s.model,
        rcNumber: s.rc,
        chassisNumber: `MD2A${String(11000000 + index * 918273)}`,
        engineNumber: `AE${String(500000 + index * 4321)}`,
        dealerName: s.dealer,
        hypothecation: s.paid >= s.tenure ? 'released' : 'marked',
        insuranceExpiry: index === 1 ? addDays(today, 9) : index === 2 ? addDays(today, -4) : addDays(today, 120 + index * 15),
        permitExpiry: index === 3 ? addDays(today, 22) : addDays(today, 240),
        fitnessExpiry: addDays(today, 180 + index * 20),
        form35Issued: s.paid >= s.tenure,
        ...(s.paid >= s.tenure ? { form35Date: addDays(today, -5), rcReceived: true, nokVerified: true } : {}),
      },
      vehiclePrice: s.price,
      downPayment: s.down,
      processingFeePct: 1.5,
      rate: s.rate,
      tenureMonths: s.tenure,
      method: s.method,
      sanctionDate: addMonths(firstEmiDate, -1),
      firstEmiDate,
      graceDays: 5,
      lateFeeType: 'flat',
      lateFeeValue: 300,
      bounceCharge: 500,
      seized: Boolean(s.seized),
      seizedOn: s.seized ? addDays(today, -10) : undefined,
      notes: '',
      createdAt: created,
      sample: true,
    };
    state.customers.push(customer);
    state.loans.push(loan);

    const schedule = buildSchedule(loan, firstEmiDate);
    const pay = (date: string, amount: number, i: number, note = '') => {
      state.entries.push({
        id: `sample-e${receipt}`,
        loanId: loan.id,
        date,
        type: 'payment',
        amount,
        mode: SAMPLE_MODES[(index + i) % SAMPLE_MODES.length],
        receiptNo: `R-${String(receipt).padStart(5, '0')}`,
        note,
        createdAt: created,
        sample: true,
      });
      receipt += 1;
    };

    schedule.slice(0, s.paid).forEach((inst, i) => {
      const day = addDays(inst.dueDate, (i + index) % 4);
      pay(day > today ? today : day, inst.amount, i);
    });
    if (s.partial) {
      pay(addDays(today, -6), s.partial, 0, 'Part payment');
    }
    if (s.bounce) {
      const day = addDays(schedule[1].dueDate, 1);
      state.entries.push({
        id: `sample-b${index}`,
        loanId: loan.id,
        date: day,
        type: 'charge',
        chargeKind: 'bounce',
        amount: 500,
        note: 'Cheque returned',
        createdAt: created,
        sample: true,
      });
      pay(addDays(day, 2), 500, 1, 'Bounce charge paid');
    }
  });

  state.settings.nextLoanNo = SAMPLES.length + 1;
  state.settings.nextReceiptNo = receipt;
  return state;
}

/**
 * Loads book & meta in separate try/catch blocks so corrupted metadata
 * can NEVER wipe a valid loan book in localStorage.
 */
export function loadInitial(today: string): { state: LedgerState; meta: LedgerMeta } {
  let state: LedgerState | null = null;
  try {
    const rawBook = localStorage.getItem(BOOK_KEY);
    if (rawBook) {
      state = readLedger(JSON.parse(rawBook));
    }
  } catch {
    state = null;
  }

  let meta: LedgerMeta = {
    lastBackupAt: null,
    saveFailed: false,
    backupDismissedAt: null,
    lastCloudBackupAt: null,
    autoCloudBackup: false,
  };
  try {
    const rawMeta = localStorage.getItem(META_KEY);
    if (rawMeta) {
      const parsed = JSON.parse(rawMeta) as Partial<LedgerMeta>;
      meta = {
        lastBackupAt: typeof parsed.lastBackupAt === 'string' ? parsed.lastBackupAt : null,
        saveFailed: false,
        backupDismissedAt:
          typeof parsed.backupDismissedAt === 'string' ? parsed.backupDismissedAt : null,
        lastCloudBackupAt:
          typeof parsed.lastCloudBackupAt === 'string' ? parsed.lastCloudBackupAt : null,
        autoCloudBackup: Boolean(parsed.autoCloudBackup),
      };
    }
  } catch {
    meta = {
      lastBackupAt: null,
      saveFailed: false,
      backupDismissedAt: null,
      lastCloudBackupAt: null,
      autoCloudBackup: false,
    };
  }

  if (!state) {
    state = sampleState(today);
    try {
      localStorage.setItem(BOOK_KEY, JSON.stringify(state));
      localStorage.setItem(META_KEY, JSON.stringify(meta));
    } catch {
      meta.saveFailed = true;
    }
  }

  return { state, meta };
}

export function persistBook(state: LedgerState, meta: LedgerMeta): boolean {
  try {
    localStorage.setItem(BOOK_KEY, JSON.stringify(state));
    localStorage.setItem(
      META_KEY,
      JSON.stringify({
        lastBackupAt: meta.lastBackupAt,
        backupDismissedAt: meta.backupDismissedAt ?? null,
        lastCloudBackupAt: meta.lastCloudBackupAt ?? null,
        autoCloudBackup: Boolean(meta.autoCloudBackup),
      }),
    );
    return true;
  } catch {
    return false;
  }
}

export function assignEntriesWithReceipts(
  state: LedgerState,
  items: Array<Omit<LedgerEntry, 'id' | 'createdAt'>>,
): { entries: LedgerEntry[]; nextReceiptNo: number } {
  const existing = new Set(
    state.entries
      .filter((e) => e.receiptNo)
      .map((e) => e.receiptNo!.trim().toUpperCase()),
  );
  let next = Math.max(state.settings.nextReceiptNo, maxReceiptNumber(state.entries) + 1);
  const now = Date.now();

  const entries: LedgerEntry[] = items.map((item, i) => {
    let receiptNo: string | undefined;
    if (item.type === 'payment') {
      const manual = (item.receiptNo ?? '').trim();
      if (manual && !existing.has(manual.toUpperCase())) {
        receiptNo = manual;
        existing.add(manual.toUpperCase());
      } else {
        const allocated = nextAvailableReceiptNo(existing, next);
        receiptNo = allocated.receiptNo;
        next = allocated.nextNum;
      }
    }
    return {
      ...item,
      id: uid('e'),
      createdAt: new Date(now + i).toISOString(),
      ...(item.type === 'payment' ? { receiptNo } : {}),
    };
  });

  return { entries, nextReceiptNo: next };
}
