import { signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  deleteField,
  doc,
  type DocumentReference,
  type FieldValue,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  type Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import type {
  AuditLogItem,
  Customer,
  Firm,
  LedgerEntry,
  LedgerState,
  Loan,
  Vehicle,
} from '../types';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './firebase';
import { readLedger, realData } from './storage';

export interface CloudMetaSummary {
  loansCount: number;
  customersCount: number;
  entriesCount: number;
  autoBackup: boolean;
  ledgerUpdatedAt: string;
  updatedAtIso: string | null;
}

interface SyncInventory {
  metaExists: boolean;
  metaFingerprint: string;
  firms: Map<string, string>;
  customers: Map<string, string>;
  loans: Map<string, string>;
  entries: Map<string, string>;
  auditLog: Map<string, string>;
}

const syncCache = new Map<string, SyncInventory>();
const BATCH_CHUNK = 350;

function isValidDocId(id: string): boolean {
  return id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);
}

function clampStr(value: string | undefined, maxLen: number): string {
  return String(value ?? '').slice(0, maxLen);
}

function clampInt(value: number | undefined, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function clampNum(value: number | undefined, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function tsToIso(val: unknown): string | null {
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as Timestamp).toDate === 'function') {
    const d = (val as Timestamp).toDate();
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  return typeof val === 'string' ? val : null;
}

function sanitizeVehicle(v: Vehicle): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {
    makeModel: clampStr(v.makeModel, 160),
    rcNumber: clampStr(v.rcNumber, 40),
    chassisNumber: clampStr(v.chassisNumber, 60),
    engineNumber: clampStr(v.engineNumber, 60),
    dealerName: clampStr(v.dealerName, 160),
    hypothecation:
      v.hypothecation === 'marked' || v.hypothecation === 'released' ? v.hypothecation : 'pending',
  };
  if (v.insuranceExpiry) out.insuranceExpiry = clampStr(v.insuranceExpiry, 16);
  if (v.permitExpiry) out.permitExpiry = clampStr(v.permitExpiry, 16);
  if (v.fitnessExpiry) out.fitnessExpiry = clampStr(v.fitnessExpiry, 16);
  if (v.form35Issued !== undefined) out.form35Issued = Boolean(v.form35Issued);
  if (v.form35Date) out.form35Date = clampStr(v.form35Date, 16);
  if (v.rcReceived !== undefined) out.rcReceived = Boolean(v.rcReceived);
  if (v.nokVerified !== undefined) out.nokVerified = Boolean(v.nokVerified);
  return out;
}

function serializeMeta(uid: string, real: LedgerState, autoBackup: boolean): Record<string, unknown> {
  const staff = (real.settings.staffList ?? [])
    .map((s) => clampStr(s.trim(), 80))
    .filter(Boolean)
    .slice(0, 50);
  const base: Record<string, unknown> = {
    ownerId: uid,
    schema: 1,
    autoBackup: Boolean(autoBackup),
    reminderTemplate: clampStr(real.settings.reminderTemplate, 2000),
    nextLoanNo: clampInt(real.settings.nextLoanNo, 1, 10_000_000, 1),
    nextReceiptNo: clampInt(real.settings.nextReceiptNo, 1, 10_000_000, 1),
    staffList: staff,
    backupReminderDays: clampInt(real.settings.backupReminderDays, 1, 365, 7),
    loansCount: clampInt(real.loans.length, 0, 100_000, 0),
    customersCount: clampInt(real.customers.length, 0, 100_000, 0),
    entriesCount: clampInt(real.entries.length, 0, 500_000, 0),
    ledgerUpdatedAt: clampStr(real.updatedAt, 64),
  };
  if (real.settings.pinHash) {
    base.pinHash = clampStr(real.settings.pinHash, 128);
  }
  return base;
}

function serializeFirm(uid: string, f: Firm): Record<string, unknown> {
  const lang = f.reminderLang === 'hi' || f.reminderLang === 'custom' ? f.reminderLang : 'en';
  const base: Record<string, unknown> = {
    ownerId: uid,
    id: clampStr(f.id, 32),
    name: clampStr(f.name.trim() || f.id, 120),
    upiId: clampStr(f.upiId, 120),
    bankDetails: clampStr(f.bankDetails, 300),
    phone: clampStr(f.phone, 32),
    address: clampStr(f.address, 400),
    reminderLang: lang,
  };
  if (typeof f.reminderTemplate === 'string') {
    base.reminderTemplate = clampStr(f.reminderTemplate, 2000);
  }
  return base;
}

function serializeCustomer(uid: string, c: Customer): Record<string, unknown> {
  return {
    ownerId: uid,
    id: clampStr(c.id, 128),
    name: clampStr(c.name.trim() || 'Unknown customer', 160),
    phone: clampStr(c.phone, 32),
    idType: c.idType === 'PAN' ? 'PAN' : 'Aadhaar',
    idLast4: clampStr(c.idLast4, 4),
    address: clampStr(c.address, 500),
    guarantorName: clampStr(c.guarantorName, 160),
    guarantorPhone: clampStr(c.guarantorPhone, 32),
    guarantorAddress: clampStr(c.guarantorAddress, 500),
    documentNotes: clampStr(c.documentNotes, 1000),
    recordCreatedAt: clampStr(c.createdAt, 64),
  };
}

function serializeLoan(uid: string, l: Loan): Record<string, unknown> {
  const base: Record<string, unknown> = {
    ownerId: uid,
    id: clampStr(l.id, 128),
    loanNo: clampStr(l.loanNo.trim() || 'AL-0001', 40),
    firmId: clampStr(l.firmId, 32),
    customerId: clampStr(l.customerId, 128),
    vehicle: sanitizeVehicle(l.vehicle),
    vehiclePrice: clampNum(l.vehiclePrice, 0, 100_000_000, 0),
    downPayment: clampNum(l.downPayment, 0, 100_000_000, 0),
    processingFeePct: clampNum(l.processingFeePct, 0, 100, 0),
    rate: clampNum(l.rate, 0, 200, 0),
    tenureMonths: clampInt(l.tenureMonths, 1, 600, 12),
    method: l.method === 'flat' || l.method === 'reducing' ? l.method : 'simple',
    sanctionDate: clampStr(l.sanctionDate, 16),
    firstEmiDate: clampStr(l.firstEmiDate, 16),
    graceDays: clampInt(l.graceDays, 0, 365, 0),
    lateFeeType:
      l.lateFeeType === 'flat' || l.lateFeeType === 'perDay' || l.lateFeeType === 'percent'
        ? l.lateFeeType
        : 'none',
    lateFeeValue: clampNum(l.lateFeeValue, 0, 1_000_000, 0),
    bounceCharge: clampNum(l.bounceCharge, 0, 1_000_000, 0),
    seized: Boolean(l.seized),
    notes: clampStr(l.notes, 2000),
    recordCreatedAt: clampStr(l.createdAt, 64),
  };
  if (l.seizedOn) base.seizedOn = clampStr(l.seizedOn, 16);
  if (l.lastReminderSentAt) base.lastReminderSentAt = clampStr(l.lastReminderSentAt, 64);
  return base;
}

function serializeEntry(uid: string, e: LedgerEntry): Record<string, unknown> {
  const base: Record<string, unknown> = {
    ownerId: uid,
    id: clampStr(e.id, 128),
    loanId: clampStr(e.loanId, 128),
    date: clampStr(e.date, 16),
    type: e.type === 'charge' || e.type === 'waiver' ? e.type : 'payment',
    amount: Math.max(0.01, clampNum(e.amount, 0.01, 100_000_000, 0.01)),
    note: clampStr(e.note, 1000),
    recordCreatedAt: clampStr(e.createdAt, 64),
  };
  if (e.mode && (e.mode === 'Cash' || e.mode === 'UPI' || e.mode === 'Bank Transfer' || e.mode === 'Cheque')) {
    base.mode = e.mode;
  }
  if (e.receiptNo) base.receiptNo = clampStr(e.receiptNo, 64);
  if (e.chargeKind && (e.chargeKind === 'bounce' || e.chargeKind === 'late' || e.chargeKind === 'other')) {
    base.chargeKind = e.chargeKind;
  }
  if (e.collectedBy) base.collectedBy = clampStr(e.collectedBy, 120);
  return base;
}

function serializeAuditLog(uid: string, item: AuditLogItem): Record<string, unknown> {
  return {
    ownerId: uid,
    id: clampStr(item.id, 128),
    at: clampStr(item.at, 64),
    action: clampStr(item.action.trim() || 'Change', 120),
    detail: clampStr(item.detail, 500),
  };
}

function stripServerFields(raw: Record<string, unknown>): Record<string, unknown> {
  const copy = { ...raw };
  delete copy.createdAt;
  delete copy.updatedAt;
  return copy;
}

function withUpdateDeletes(
  payload: Record<string, unknown>,
  immutableKeys: string[],
  optionalKeys: string[],
): Record<string, unknown | FieldValue> {
  const out: Record<string, unknown | FieldValue> = {};
  for (const [k, v] of Object.entries(payload)) {
    if (immutableKeys.includes(k)) continue;
    out[k] = v;
  }
  for (const k of optionalKeys) {
    if (!(k in payload)) out[k] = deleteField();
  }
  out.updatedAt = serverTimestamp();
  return out;
}

type BatchOp =
  | { kind: 'set'; ref: DocumentReference; data: Record<string, unknown> }
  | { kind: 'update'; ref: DocumentReference; data: Record<string, unknown | FieldValue> }
  | { kind: 'delete'; ref: DocumentReference };

async function commitOps(ops: BatchOp[], pathHint: string): Promise<void> {
  for (let i = 0; i < ops.length; i += BATCH_CHUNK) {
    const chunk = ops.slice(i, i + BATCH_CHUNK);
    const batch = writeBatch(db);
    for (const op of chunk) {
      if (op.kind === 'set') batch.set(op.ref, op.data);
      else if (op.kind === 'update') batch.update(op.ref, op.data);
      else batch.delete(op.ref);
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, pathHint);
    }
  }
}

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutGoogle(): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (uid) syncCache.delete(uid);
  await signOut(auth);
}

export function clearCloudCache(uid?: string): void {
  if (uid) syncCache.delete(uid);
  else syncCache.clear();
}

export async function getCloudMeta(uid: string): Promise<CloudMetaSummary | null> {
  const path = `users/${uid}/meta/main`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'meta', 'main'));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      loansCount: Number(d.loansCount) || 0,
      customersCount: Number(d.customersCount) || 0,
      entriesCount: Number(d.entriesCount) || 0,
      autoBackup: Boolean(d.autoBackup),
      ledgerUpdatedAt: typeof d.ledgerUpdatedAt === 'string' ? d.ledgerUpdatedAt : '',
      updatedAtIso: tsToIso(d.updatedAt),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

async function listOwnedDocs(
  uid: string,
  sub: 'firms' | 'customers' | 'loans' | 'entries' | 'auditLog',
  maxDocs: number,
): Promise<Array<{ id: string; data: Record<string, unknown> }>> {
  const path = `users/${uid}/${sub}`;
  try {
    const q = query(
      collection(db, 'users', uid, sub),
      where('ownerId', '==', uid),
      limit(maxDocs),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, data: d.data() as Record<string, unknown> }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

async function ensureInventory(uid: string): Promise<SyncInventory> {
  const cached = syncCache.get(uid);
  if (cached) return cached;

  const metaPath = `users/${uid}/meta/main`;
  let metaExists = false;
  let metaFingerprint = '';
  try {
    const metaSnap = await getDoc(doc(db, 'users', uid, 'meta', 'main'));
    if (metaSnap.exists()) {
      metaExists = true;
      metaFingerprint = JSON.stringify(stripServerFields(metaSnap.data() as Record<string, unknown>));
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, metaPath);
  }

  const [firms, customers, loans, entries, auditLog] = metaExists
    ? await Promise.all([
        listOwnedDocs(uid, 'firms', 10),
        listOwnedDocs(uid, 'customers', 5000),
        listOwnedDocs(uid, 'loans', 5000),
        listOwnedDocs(uid, 'entries', 25000),
        listOwnedDocs(uid, 'auditLog', 300),
      ])
    : [[], [], [], [], []];

  const toMap = (rows: Array<{ id: string; data: Record<string, unknown> }>) => {
    const m = new Map<string, string>();
    for (const r of rows) {
      m.set(r.id, JSON.stringify(stripServerFields(r.data)));
    }
    return m;
  };

  const inv: SyncInventory = {
    metaExists,
    metaFingerprint,
    firms: toMap(firms),
    customers: toMap(customers),
    loans: toMap(loans),
    entries: toMap(entries),
    auditLog: toMap(auditLog),
  };
  syncCache.set(uid, inv);
  return inv;
}

export async function syncLedgerToCloud(
  uid: string,
  state: LedgerState,
  autoBackup: boolean,
): Promise<CloudMetaSummary> {
  const real = realData(state);
  const inv = await ensureInventory(uid);
  const ops: BatchOp[] = [];
  const nextInv: SyncInventory = {
    metaExists: true,
    metaFingerprint: '',
    firms: new Map(),
    customers: new Map(),
    loans: new Map(),
    entries: new Map(),
    auditLog: new Map(),
  };

  // Meta document MUST be placed first so existsAfter(meta/main) holds in the first batch.
  const metaPayload = serializeMeta(uid, real, autoBackup);
  const metaFp = JSON.stringify(metaPayload);
  nextInv.metaFingerprint = metaFp;
  const metaRef = doc(db, 'users', uid, 'meta', 'main');
  if (!inv.metaExists) {
    ops.push({
      kind: 'set',
      ref: metaRef,
      data: { ...metaPayload, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
    });
  } else if (inv.metaFingerprint !== metaFp) {
    ops.push({
      kind: 'update',
      ref: metaRef,
      data: withUpdateDeletes(metaPayload, ['ownerId', 'schema'], ['pinHash']),
    });
  }

  const queueCollection = <T extends { id: string }>(
    sub: 'firms' | 'customers' | 'loans' | 'entries' | 'auditLog',
    items: T[],
    serialize: (item: T) => Record<string, unknown>,
    optionalKeys: string[],
    prevMap: Map<string, string>,
    nextMap: Map<string, string>,
  ) => {
    for (const item of items) {
      if (!isValidDocId(item.id)) continue;
      const payload = serialize(item);
      const fp = JSON.stringify(payload);
      nextMap.set(item.id, fp);
      const prevFp = prevMap.get(item.id);
      const ref = doc(db, 'users', uid, sub, item.id);
      if (prevFp === undefined) {
        ops.push({
          kind: 'set',
          ref,
          data: { ...payload, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
        });
      } else if (prevFp !== fp) {
        ops.push({
          kind: 'update',
          ref,
          data: withUpdateDeletes(payload, ['ownerId', 'id'], optionalKeys),
        });
      }
    }
    for (const existingId of prevMap.keys()) {
      if (!nextMap.has(existingId)) {
        ops.push({ kind: 'delete', ref: doc(db, 'users', uid, sub, existingId) });
      }
    }
  };

  queueCollection(
    'firms',
    real.firms,
    (f) => serializeFirm(uid, f),
    ['reminderTemplate'],
    inv.firms,
    nextInv.firms,
  );
  queueCollection(
    'customers',
    real.customers,
    (c) => serializeCustomer(uid, c),
    [],
    inv.customers,
    nextInv.customers,
  );
  queueCollection(
    'loans',
    real.loans,
    (l) => serializeLoan(uid, l),
    ['seizedOn', 'lastReminderSentAt'],
    inv.loans,
    nextInv.loans,
  );
  queueCollection(
    'entries',
    real.entries.filter((e) => e.amount > 0),
    (e) => serializeEntry(uid, e),
    ['mode', 'receiptNo', 'chargeKind', 'collectedBy'],
    inv.entries,
    nextInv.entries,
  );
  queueCollection(
    'auditLog',
    (real.auditLog ?? []).slice(0, 300),
    (item) => serializeAuditLog(uid, item),
    [],
    inv.auditLog,
    nextInv.auditLog,
  );

  if (ops.length > 0) {
    await commitOps(ops, `users/${uid}`);
  }
  syncCache.set(uid, nextInv);

  return {
    loansCount: real.loans.length,
    customersCount: real.customers.length,
    entriesCount: real.entries.length,
    autoBackup,
    ledgerUpdatedAt: real.updatedAt,
    updatedAtIso: new Date().toISOString(),
  };
}

export async function updateCloudAutoBackup(uid: string, autoBackup: boolean): Promise<void> {
  const path = `users/${uid}/meta/main`;
  const inv = syncCache.get(uid);
  if (inv && !inv.metaExists) return;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'meta', 'main'));
    if (!snap.exists()) return;
    await commitOps(
      [
        {
          kind: 'update',
          ref: doc(db, 'users', uid, 'meta', 'main'),
          data: { autoBackup: Boolean(autoBackup), updatedAt: serverTimestamp() },
        },
      ],
      path,
    );
    syncCache.delete(uid);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function restoreLedgerFromCloud(
  uid: string,
): Promise<{ state: LedgerState; meta: CloudMetaSummary } | null> {
  const metaPath = `users/${uid}/meta/main`;
  let metaData: Record<string, unknown> | null = null;
  try {
    const metaSnap = await getDoc(doc(db, 'users', uid, 'meta', 'main'));
    if (!metaSnap.exists()) return null;
    metaData = metaSnap.data() as Record<string, unknown>;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, metaPath);
  }

  const [firmRows, custRows, loanRows, entryRows, logRows] = await Promise.all([
    listOwnedDocs(uid, 'firms', 10),
    listOwnedDocs(uid, 'customers', 5000),
    listOwnedDocs(uid, 'loans', 5000),
    listOwnedDocs(uid, 'entries', 25000),
    listOwnedDocs(uid, 'auditLog', 300),
  ]);

  const rawBook = {
    schema: 1,
    firms: firmRows.map((r) => ({
      id: r.data.id,
      name: r.data.name,
      upiId: r.data.upiId,
      bankDetails: r.data.bankDetails,
      phone: r.data.phone,
      address: r.data.address,
      reminderLang: r.data.reminderLang,
      ...(typeof r.data.reminderTemplate === 'string'
        ? { reminderTemplate: r.data.reminderTemplate }
        : {}),
    })),
    customers: custRows.map((r) => ({
      id: r.data.id,
      name: r.data.name,
      phone: r.data.phone,
      idType: r.data.idType,
      idLast4: r.data.idLast4,
      address: r.data.address,
      guarantorName: r.data.guarantorName,
      guarantorPhone: r.data.guarantorPhone,
      guarantorAddress: r.data.guarantorAddress,
      documentNotes: r.data.documentNotes,
      createdAt: r.data.recordCreatedAt,
    })),
    loans: loanRows.map((r) => ({
      id: r.data.id,
      loanNo: r.data.loanNo,
      firmId: r.data.firmId,
      customerId: r.data.customerId,
      vehicle: r.data.vehicle,
      vehiclePrice: r.data.vehiclePrice,
      downPayment: r.data.downPayment,
      processingFeePct: r.data.processingFeePct,
      rate: r.data.rate,
      tenureMonths: r.data.tenureMonths,
      method: r.data.method,
      sanctionDate: r.data.sanctionDate,
      firstEmiDate: r.data.firstEmiDate,
      graceDays: r.data.graceDays,
      lateFeeType: r.data.lateFeeType,
      lateFeeValue: r.data.lateFeeValue,
      bounceCharge: r.data.bounceCharge,
      seized: r.data.seized,
      ...(typeof r.data.seizedOn === 'string' ? { seizedOn: r.data.seizedOn } : {}),
      ...(typeof r.data.lastReminderSentAt === 'string'
        ? { lastReminderSentAt: r.data.lastReminderSentAt }
        : {}),
      notes: r.data.notes,
      createdAt: r.data.recordCreatedAt,
    })),
    entries: entryRows.map((r) => ({
      id: r.data.id,
      loanId: r.data.loanId,
      date: r.data.date,
      type: r.data.type,
      amount: r.data.amount,
      ...(typeof r.data.mode === 'string' ? { mode: r.data.mode } : {}),
      ...(typeof r.data.receiptNo === 'string' ? { receiptNo: r.data.receiptNo } : {}),
      ...(typeof r.data.chargeKind === 'string' ? { chargeKind: r.data.chargeKind } : {}),
      ...(typeof r.data.collectedBy === 'string' ? { collectedBy: r.data.collectedBy } : {}),
      note: r.data.note,
      createdAt: r.data.recordCreatedAt,
    })),
    auditLog: logRows
      .map((r) => ({
        id: String(r.data.id ?? r.id),
        at: String(r.data.at ?? ''),
        action: String(r.data.action ?? ''),
        detail: String(r.data.detail ?? ''),
      }))
      .sort((a, b) => b.at.localeCompare(a.at)),
    settings: {
      reminderTemplate: metaData.reminderTemplate,
      nextLoanNo: metaData.nextLoanNo,
      nextReceiptNo: metaData.nextReceiptNo,
      staffList: metaData.staffList,
      ...(typeof metaData.pinHash === 'string' ? { pinHash: metaData.pinHash } : {}),
      backupReminderDays: metaData.backupReminderDays,
    },
    updatedAt: metaData.ledgerUpdatedAt,
  };

  const state = readLedger(rawBook);
  if (!state) return null;

  const toMap = (rows: Array<{ id: string; data: Record<string, unknown> }>) => {
    const m = new Map<string, string>();
    for (const r of rows) m.set(r.id, JSON.stringify(stripServerFields(r.data)));
    return m;
  };
  syncCache.set(uid, {
    metaExists: true,
    metaFingerprint: JSON.stringify(stripServerFields(metaData)),
    firms: toMap(firmRows),
    customers: toMap(custRows),
    loans: toMap(loanRows),
    entries: toMap(entryRows),
    auditLog: toMap(logRows),
  });

  return {
    state,
    meta: {
      loansCount: Number(metaData.loansCount) || state.loans.length,
      customersCount: Number(metaData.customersCount) || state.customers.length,
      entriesCount: Number(metaData.entriesCount) || state.entries.length,
      autoBackup: Boolean(metaData.autoBackup),
      ledgerUpdatedAt: typeof metaData.ledgerUpdatedAt === 'string' ? metaData.ledgerUpdatedAt : state.updatedAt,
      updatedAtIso: tsToIso(metaData.updatedAt),
    },
  };
}

export async function deleteCloudBackup(uid: string): Promise<void> {
  const [firms, customers, loans, entries, auditLog] = await Promise.all([
    listOwnedDocs(uid, 'firms', 10),
    listOwnedDocs(uid, 'customers', 5000),
    listOwnedDocs(uid, 'loans', 5000),
    listOwnedDocs(uid, 'entries', 25000),
    listOwnedDocs(uid, 'auditLog', 300),
  ]);

  const ops: BatchOp[] = [];
  const addDeletes = (sub: 'firms' | 'customers' | 'loans' | 'entries' | 'auditLog', rows: Array<{ id: string }>) => {
    for (const r of rows) {
      ops.push({ kind: 'delete', ref: doc(db, 'users', uid, sub, r.id) });
    }
  };
  addDeletes('firms', firms);
  addDeletes('customers', customers);
  addDeletes('loans', loans);
  addDeletes('entries', entries);
  addDeletes('auditLog', auditLog);
  ops.push({ kind: 'delete', ref: doc(db, 'users', uid, 'meta', 'main') });

  await commitOps(ops, `users/${uid}`);
  syncCache.delete(uid);
}
