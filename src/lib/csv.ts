import type { Customer, LedgerEntry, LedgerState, Loan } from '../types';
import { computeLoan, MAX_TENURE_MONTHS } from './finance';
import {
  parseDate,
  parseStrictAmount,
  PAYMENT_MODES,
  phoneDigits,
  STATUS_LABEL,
  uid,
} from './format';
import {
  extractSeqNumber,
  formatLoanNo,
  maxLoanNumber,
  maxReceiptNumber,
} from './storage';

const LOAN_HEADERS = [
  'loan_no', 'firm', 'status', 'customer_name', 'phone', 'id_type', 'id_last4',
  'address', 'guarantor_name', 'guarantor_phone', 'guarantor_address', 'document_notes',
  'make_model', 'rc_number', 'chassis_number', 'engine_number', 'dealer', 'hypothecation',
  'insurance_expiry', 'permit_expiry', 'fitness_expiry', 'form35_issued', 'form35_date',
  'rc_received', 'nok_verified',
  'vehicle_price', 'down_payment', 'processing_fee_pct', 'interest_method', 'rate',
  'tenure_months', 'sanction_date', 'first_emi_date', 'grace_days', 'late_fee_type',
  'late_fee_value', 'bounce_charge', 'notes', 'emi', 'total_payable', 'paid',
  'outstanding', 'overdue',
];

const ENTRY_HEADERS = [
  'loan_no', 'date', 'type', 'amount', 'mode', 'receipt_no', 'charge_kind', 'collected_by', 'note',
];

/** Neutralizes spreadsheet formula injection on string cells without breaking numbers. */
function safeCell(value: unknown): string {
  if (typeof value === 'number') return String(value);
  let text = String(value ?? '');
  if (text && /^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) {
    text = `'${text}`;
  }
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCSV(rows: unknown[][]): string {
  return rows.map((row) => row.map(safeCell).join(',')).join('\r\n');
}

export function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const input = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"' && input[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && input[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  row.push(field);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

export function loansCSV(state: LedgerState, today: string): string {
  const rows: unknown[][] = [[...LOAN_HEADERS]];
  for (const loan of state.loans) {
    const c = state.customers.find((x) => x.id === loan.customerId);
    const firm = state.firms.find((f) => f.id === loan.firmId);
    const view = computeLoan(loan, state.entries, today);
    rows.push([
      loan.loanNo, firm?.name ?? '', STATUS_LABEL[view.status], c?.name ?? '',
      c?.phone ?? '', c?.idType ?? '', c?.idLast4 ?? '', c?.address ?? '',
      c?.guarantorName ?? '', c?.guarantorPhone ?? '', c?.guarantorAddress ?? '',
      c?.documentNotes ?? '', loan.vehicle.makeModel, loan.vehicle.rcNumber,
      loan.vehicle.chassisNumber, loan.vehicle.engineNumber, loan.vehicle.dealerName,
      loan.vehicle.hypothecation,
      loan.vehicle.insuranceExpiry ?? '', loan.vehicle.permitExpiry ?? '',
      loan.vehicle.fitnessExpiry ?? '', loan.vehicle.form35Issued ? 'yes' : '',
      loan.vehicle.form35Date ?? '', loan.vehicle.rcReceived ? 'yes' : '',
      loan.vehicle.nokVerified ? 'yes' : '',
      loan.vehiclePrice, loan.downPayment,
      loan.processingFeePct, loan.method, loan.rate, loan.tenureMonths,
      loan.sanctionDate, loan.firstEmiDate, loan.graceDays, loan.lateFeeType,
      loan.lateFeeValue, loan.bounceCharge, loan.notes, view.terms.emi,
      view.terms.totalPayable, view.paidTotal, view.outstanding, view.overdueAmount,
    ]);
  }
  return toCSV(rows);
}

export function entriesCSV(state: LedgerState): string {
  const loanNo = new Map(state.loans.map((l) => [l.id, l.loanNo]));
  const rows: unknown[][] = [[...ENTRY_HEADERS]];
  for (const e of [...state.entries].sort((a, b) => a.date.localeCompare(b.date))) {
    rows.push([
      loanNo.get(e.loanId) ?? '', e.date, e.type, e.amount, e.mode ?? '',
      e.receiptNo ?? '', e.chargeKind ?? '', e.collectedBy ?? '', e.note,
    ]);
  }
  return toCSV(rows);
}

function table(text: string): { headers: string[]; records: Array<Record<string, string>> } {
  const rows = parseCSV(text);
  const headers = (rows[0] ?? []).map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
  const records = rows.slice(1).map((row) =>
    Object.fromEntries(headers.map((h, i) => [h, (row[i] ?? '').trim()])),
  );
  return { headers, records };
}

/**
 * Matches firm strictly by exact name or explicit "f1"/"firm 1"/"1" token,
 * never grabbing random digits from words like "My Firm 2024".
 */
function firmFor(state: LedgerState, value: string): string {
  const text = value.trim().toLowerCase();
  if (!text) return 'f1';
  const byName = state.firms.find((f) => f.name.trim().toLowerCase() === text);
  if (byName) return byName.id;
  const explicit = /^(?:f|firm\s*)?([123])$/.exec(text);
  return explicit ? `f${explicit[1]}` : 'f1';
}

export interface ImportResult {
  kind: 'loans' | 'entries';
  added: number;
  skipped: string[];
  state: LedgerState;
}

export function importCSV(text: string, state: LedgerState, today: string): ImportResult {
  const { headers, records } = table(text);
  const now = new Date().toISOString();

  if (headers.includes('customer_name') && headers.includes('vehicle_price')) {
    const customers = [...state.customers];
    const loans = [...state.loans];
    let nextLoanNo = Math.max(state.settings.nextLoanNo, maxLoanNumber(loans) + 1);
    const skipped: string[] = [];
    let added = 0;

    records.forEach((r, i) => {
      const line = i + 2;
      const sanction = parseDate(r.sanction_date ?? '');
      const firstEmi = parseDate(r.first_emi_date ?? '');
      const price = parseStrictAmount(r.vehicle_price ?? '');
      const down = parseStrictAmount(r.down_payment ?? '');
      const procPct = parseStrictAmount(r.processing_fee_pct ?? '');
      const rate = parseStrictAmount(r.rate ?? '');
      const tenureRaw = parseStrictAmount(r.tenure_months ?? '');
      const graceRaw = parseStrictAmount(r.grace_days ?? '');
      const lateVal = parseStrictAmount(r.late_fee_value ?? '');
      const bounce = parseStrictAmount(r.bounce_charge ?? '');

      if (!r.customer_name) {
        skipped.push(`Row ${line}: customer name is missing`);
        return;
      }
      if (!sanction || !firstEmi) {
        skipped.push(`Row ${line}: sanction or first EMI date is invalid`);
        return;
      }
      if (sanction > today) {
        skipped.push(`Row ${line}: sanction date cannot be in the future`);
        return;
      }
      if (firstEmi < sanction) {
        skipped.push(`Row ${line}: first EMI date cannot be before sanction date`);
        return;
      }
      if (price === null || price <= 0) {
        skipped.push(`Row ${line}: vehicle price must be a positive number`);
        return;
      }
      if (down === null || down >= price) {
        skipped.push(`Row ${line}: down payment must be a valid amount less than vehicle price`);
        return;
      }
      if (tenureRaw === null || Math.round(tenureRaw) < 1 || Math.round(tenureRaw) > MAX_TENURE_MONTHS) {
        skipped.push(`Row ${line}: tenure must be between 1 and ${MAX_TENURE_MONTHS} months`);
        return;
      }
      if (procPct === null || rate === null || graceRaw === null || lateVal === null || bounce === null) {
        skipped.push(`Row ${line}: contains a negative or invalid numeric value`);
        return;
      }

      const tenure = Math.round(tenureRaw);
      let loanNo = (r.loan_no ?? '').trim().toUpperCase();
      if (!loanNo) {
        while (loans.some((l) => l.loanNo.toUpperCase() === formatLoanNo(nextLoanNo))) {
          nextLoanNo += 1;
        }
        loanNo = formatLoanNo(nextLoanNo);
        nextLoanNo += 1;
      } else {
        if (loans.some((l) => l.loanNo.toUpperCase() === loanNo)) {
          skipped.push(`Row ${line}: loan ${loanNo} is already in the book`);
          return;
        }
        const seq = extractSeqNumber(loanNo, 'AL');
        if (seq >= nextLoanNo) nextLoanNo = seq + 1;
      }

      const normPhone = phoneDigits(r.phone ?? '');
      let customer: Customer | undefined = customers.find(
        (c) =>
          normPhone &&
          phoneDigits(c.phone) === normPhone &&
          c.name.trim().toLowerCase() === r.customer_name.trim().toLowerCase(),
      );
      if (!customer) {
        customer = {
          id: uid('c'),
          name: r.customer_name.trim(),
          phone: normPhone,
          idType: /pan/i.test(r.id_type ?? '') ? 'PAN' : 'Aadhaar',
          idLast4: (r.id_last4 ?? '').trim().slice(-4).toUpperCase(),
          address: r.address ?? '',
          guarantorName: r.guarantor_name ?? '',
          guarantorPhone: phoneDigits(r.guarantor_phone ?? ''),
          guarantorAddress: r.guarantor_address ?? '',
          documentNotes: r.document_notes ?? '',
          createdAt: now,
        };
        customers.push(customer);
      }

      const method: Loan['method'] =
        (['simple', 'flat', 'reducing'] as const).find((m) =>
          (r.interest_method ?? '').toLowerCase().startsWith(m),
        ) ?? 'simple';
      const lateFeeType: Loan['lateFeeType'] =
        (['none', 'flat', 'perDay', 'percent'] as const).find(
          (t) => t.toLowerCase() === (r.late_fee_type ?? '').toLowerCase(),
        ) ?? 'none';
      const hyp = (r.hypothecation ?? '').toLowerCase();
      const seized = /seized|npa/i.test(r.status ?? '');

      const insuranceExpiry = parseDate(r.insurance_expiry ?? '');
      const permitExpiry = parseDate(r.permit_expiry ?? '');
      const fitnessExpiry = parseDate(r.fitness_expiry ?? '');
      const form35Date = parseDate(r.form35_date ?? '');
      const isYes = (val?: string) => /^(yes|true|1|y)$/i.test((val ?? '').trim());

      loans.push({
        id: uid('l'),
        loanNo,
        firmId: firmFor(state, r.firm ?? ''),
        customerId: customer.id,
        vehicle: {
          makeModel: r.make_model ?? '',
          rcNumber: (r.rc_number ?? '').trim().toUpperCase(),
          chassisNumber: (r.chassis_number ?? '').trim().toUpperCase(),
          engineNumber: (r.engine_number ?? '').trim().toUpperCase(),
          dealerName: r.dealer ?? '',
          hypothecation: hyp === 'marked' || hyp === 'released' ? hyp : 'pending',
          ...(insuranceExpiry ? { insuranceExpiry } : {}),
          ...(permitExpiry ? { permitExpiry } : {}),
          ...(fitnessExpiry ? { fitnessExpiry } : {}),
          ...(isYes(r.form35_issued) ? { form35Issued: true } : {}),
          ...(form35Date ? { form35Date } : {}),
          ...(isYes(r.rc_received) ? { rcReceived: true } : {}),
          ...(isYes(r.nok_verified) ? { nokVerified: true } : {}),
        },
        vehiclePrice: price,
        downPayment: down,
        processingFeePct: procPct,
        rate,
        tenureMonths: tenure,
        method,
        sanctionDate: sanction,
        firstEmiDate: firstEmi,
        graceDays: Math.round(graceRaw),
        lateFeeType,
        lateFeeValue: lateVal,
        bounceCharge: bounce,
        seized,
        ...(seized ? { seizedOn: today } : {}),
        notes: r.notes ?? '',
        createdAt: now,
      });
      added += 1;
    });

    return {
      kind: 'loans',
      added,
      skipped,
      state: {
        ...state,
        customers,
        loans,
        settings: { ...state.settings, nextLoanNo },
      },
    };
  }

  if (headers.includes('loan_no') && headers.includes('amount') && headers.includes('date')) {
    const entries = [...state.entries];
    let nextReceiptNo = Math.max(state.settings.nextReceiptNo, maxReceiptNumber(entries) + 1);
    const skipped: string[] = [];
    let added = 0;

    records.forEach((r, i) => {
      const line = i + 2;
      const loanCode = (r.loan_no ?? '').trim().toUpperCase();
      const loan = state.loans.find((l) => l.loanNo.trim().toUpperCase() === loanCode);
      const date = parseDate(r.date ?? '');
      const amount = parseStrictAmount(r.amount ?? '');

      if (!loan) {
        skipped.push(`Row ${line}: no loan numbered ${r.loan_no || '(blank)'}`);
        return;
      }
      if (!date) {
        skipped.push(`Row ${line}: date is invalid`);
        return;
      }
      if (date > today) {
        skipped.push(`Row ${line}: date cannot be in the future`);
        return;
      }
      if (date < loan.sanctionDate) {
        skipped.push(`Row ${line}: date is before loan sanction date`);
        return;
      }
      if (amount === null || amount <= 0) {
        skipped.push(`Row ${line}: amount must be a positive number`);
        return;
      }

      const type: LedgerEntry['type'] =
        (['payment', 'charge', 'waiver'] as const).find(
          (t) => t === (r.type ?? '').toLowerCase(),
        ) ?? 'payment';
      const receiptNo = (r.receipt_no ?? '').trim() || undefined;
      if (
        receiptNo &&
        entries.some((e) => e.receiptNo?.trim().toUpperCase() === receiptNo.toUpperCase())
      ) {
        skipped.push(`Row ${line}: receipt ${receiptNo} is already in the book`);
        return;
      }
      if (receiptNo) {
        const seq = extractSeqNumber(receiptNo, 'R');
        if (seq >= nextReceiptNo) nextReceiptNo = seq + 1;
      }
      const mode =
        PAYMENT_MODES.find((m) => m.toLowerCase() === (r.mode ?? '').toLowerCase()) ?? 'Cash';
      const chargeKind: LedgerEntry['chargeKind'] =
        r.charge_kind === 'bounce' || r.charge_kind === 'late' ? r.charge_kind : 'other';

      const collectedBy = (r.collected_by ?? '').trim();
      entries.push({
        id: uid('e'),
        loanId: loan.id,
        date,
        type,
        amount: Math.round(amount * 100) / 100,
        note: r.note ?? '',
        createdAt: now,
        ...(type === 'payment'
          ? {
              mode,
              ...(receiptNo ? { receiptNo } : {}),
              ...(collectedBy ? { collectedBy } : {}),
            }
          : {}),
        ...(type === 'charge' ? { chargeKind } : {}),
      });
      added += 1;
    });

    return {
      kind: 'entries',
      added,
      skipped,
      state: {
        ...state,
        entries,
        settings: { ...state.settings, nextReceiptNo },
      },
    };
  }

  throw new Error('unrecognised');
}
