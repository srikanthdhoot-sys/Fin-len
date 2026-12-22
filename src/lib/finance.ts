import type {
  ComputedTerms,
  Customer,
  FirmId,
  LedgerEntry,
  LedgerKind,
  LedgerLine,
  LedgerState,
  Loan,
  LoanTermsInput,
  LoanView,
  ScheduleRow,
} from '../types';
import {
  addDays,
  addMonths,
  daysBetween,
  monthKey,
  MONEY_EPS,
  roundMoney,
} from './format';

export const MAX_TENURE_MONTHS = 240;

function clean(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

export function installmentAmounts(
  t: LoanTermsInput,
): Array<{ amount: number; principal: number; interest: number }> {
  const principal = Math.round(Math.max(0, clean(t.vehiclePrice) - clean(t.downPayment)));
  const n = Math.min(MAX_TENURE_MONTHS, Math.max(1, Math.round(clean(t.tenureMonths)) || 1));
  const rate = clean(t.rate);
  if (principal === 0) {
    return Array.from({ length: n }, () => ({ amount: 0, principal: 0, interest: 0 }));
  }
  if (t.method === 'reducing') {
    const r = rate / 1200;
    const raw =
      r === 0 ? principal / n : (principal * r * (1 + r) ** n) / ((1 + r) ** n - 1);
    const emi = Math.ceil(raw);
    const rows: Array<{ amount: number; principal: number; interest: number }> = [];
    let balance = principal;
    for (let i = 1; i <= n; i++) {
      const interest = Math.round(balance * r);
      const principalPart = i === n ? balance : Math.min(balance, emi - interest);
      rows.push({ amount: principalPart + interest, principal: principalPart, interest });
      balance -= principalPart;
    }
    return rows;
  }
  const totalInterest =
    t.method === 'flat'
      ? Math.round((principal * rate * n) / 100)
      : Math.round((principal * rate * n) / 1200);
  const total = principal + totalInterest;
  const emi = total / n >= n ? Math.ceil(total / n) : Math.floor(total / n);
  const interestEach = Math.floor(totalInterest / n);
  return Array.from({ length: n }, (_, i) => {
    const last = i === n - 1;
    const amount = last ? total - emi * (n - 1) : emi;
    const interest = last ? totalInterest - interestEach * (n - 1) : interestEach;
    return { amount, principal: amount - interest, interest };
  });
}

export function computeTerms(t: LoanTermsInput): ComputedTerms {
  const rows = installmentAmounts(t);
  const principal = Math.round(Math.max(0, clean(t.vehiclePrice) - clean(t.downPayment)));
  const processingFee = Math.round((principal * clean(t.processingFeePct)) / 100);
  const totalInterest = rows.reduce((sum, r) => sum + r.interest, 0);
  return {
    principal,
    processingFee,
    netDisbursed: principal - processingFee,
    totalInterest,
    totalPayable: principal + totalInterest,
    emi: rows[0]?.amount ?? 0,
    lastEmi: rows[rows.length - 1]?.amount ?? 0,
  };
}

export function buildSchedule(
  t: LoanTermsInput,
  firstEmiDate: string,
): Array<{ no: number; dueDate: string; amount: number; principal: number; interest: number }> {
  return installmentAmounts(t).map((row, i) => ({
    no: i + 1,
    dueDate: addMonths(firstEmiDate, i),
    ...row,
  }));
}

export const LEDGER_KIND_ORDER: Record<LedgerKind, number> = {
  opening: 0,
  charge: 1,
  lateFee: 2,
  payment: 3,
  waiver: 4,
};

function byEntryOrder(a: LedgerEntry, b: LedgerEntry): number {
  if (a.date !== b.date) return a.date.localeCompare(b.date);
  const orderA = LEDGER_KIND_ORDER[a.type] ?? 9;
  const orderB = LEDGER_KIND_ORDER[b.type] ?? 9;
  if (orderA !== orderB) return orderA - orderB;
  return (a.createdAt ?? '').localeCompare(b.createdAt ?? '');
}

export function compareLedgerLines(a: LedgerLine, b: LedgerLine): number {
  if (a.date !== b.date) return a.date.localeCompare(b.date);
  return (LEDGER_KIND_ORDER[a.kind] ?? 9) - (LEDGER_KIND_ORDER[b.kind] ?? 9);
}

function lateFeeFor(
  loan: Loan,
  inst: { dueDate: string; amount: number },
  settledOn: string,
): { fee: number; daysLate: number } {
  const daysLate = daysBetween(inst.dueDate, settledOn);
  const grace = Math.max(0, Math.round(clean(loan.graceDays)));
  if (daysLate <= grace || loan.lateFeeType === 'none' || inst.amount === 0) {
    return { fee: 0, daysLate: Math.max(0, daysLate) };
  }
  const value = clean(loan.lateFeeValue);
  const fee =
    loan.lateFeeType === 'flat'
      ? value
      : loan.lateFeeType === 'percent'
        ? Math.round((inst.amount * value) / 100)
        : value * daysLate;
  return { fee: Math.round(fee), daysLate };
}

interface Obligation {
  kind: 'emi' | 'charge';
  index: number;
  dueDate: string;
  amount: number;
  paid: number;
  paidOn?: string;
}

/**
 * Chronological waterfall loan computation:
 * - EMIs and manual charges are ordered by due date (EMIs on dueDate, charges on charge.date)
 *   so paying a bounce charge between two EMIs clears that charge instead of bleeding into a future EMI.
 * - Waivers are applied chronologically: they first cover unpaid manual charges and late fees
 *   accrued up to the waiver date, then any surplus settles unpaid EMIs on the waiver date so
 *   per-day late fees stop accruing accurately.
 */
export function computeLoan(loan: Loan, entries: LedgerEntry[], today: string): LoanView {
  const terms = computeTerms(loan);
  const schedule = buildSchedule(loan, loan.firstEmiDate);
  const mine = entries.filter((e) => e && e.loanId === loan.id).sort(byEntryOrder);
  const payments = mine.filter((e) => e.type === 'payment');
  const waivers = mine.filter((e) => e.type === 'waiver');
  const charges = mine.filter((e) => e.type === 'charge');

  const paidTotal = roundMoney(payments.reduce((s, e) => s + clean(e.amount), 0));
  const waivedTotal = roundMoney(waivers.reduce((s, e) => s + clean(e.amount), 0));
  const manualCharges = roundMoney(charges.reduce((s, e) => s + clean(e.amount), 0));

  const feeDay = loan.seized && loan.seizedOn && loan.seizedOn < today ? loan.seizedOn : today;

  // Build chronological obligations (EMIs + manual charges)
  const obligations: Obligation[] = [
    ...schedule.map((inst, index) => ({
      kind: 'emi' as const,
      index,
      dueDate: inst.dueDate,
      amount: inst.amount,
      paid: 0,
    })),
    ...charges.map((ch, index) => ({
      kind: 'charge' as const,
      index,
      dueDate: ch.date,
      amount: clean(ch.amount),
      paid: 0,
    })),
  ].sort((a, b) => {
    if (a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
    if (a.kind !== b.kind) return a.kind === 'emi' ? -1 : 1;
    return a.index - b.index;
  });

  const emiObs: Obligation[] = new Array(schedule.length);
  for (const ob of obligations) {
    if (ob.kind === 'emi') emiObs[ob.index] = ob;
  }

  const applyToObligations = (amount: number, creditDate: string, onlyChargesDueBy?: string): number => {
    let left = roundMoney(amount);
    for (const ob of obligations) {
      if (left <= MONEY_EPS) break;
      if (onlyChargesDueBy !== undefined) {
        if (ob.kind !== 'charge' || ob.dueDate > onlyChargesDueBy) continue;
      }
      const need = roundMoney(ob.amount - ob.paid);
      if (need <= MONEY_EPS) continue;
      const take = Math.min(need, left);
      ob.paid = roundMoney(ob.paid + take);
      left = roundMoney(left - take);
      if (ob.paid + MONEY_EPS >= ob.amount) {
        ob.paid = ob.amount;
        ob.paidOn = creditDate;
      }
    }
    return left;
  };

  let waivedLateFees = 0;

  // Merge payments & waivers in chronological order (payments first on same date)
  const credits = [
    ...payments.map((p) => ({ date: p.date, type: 'payment' as const, amount: clean(p.amount), createdAt: p.createdAt })),
    ...waivers.map((w) => ({ date: w.date, type: 'waiver' as const, amount: clean(w.amount), createdAt: w.createdAt })),
  ].sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    if (a.type !== b.type) return a.type === 'payment' ? -1 : 1;
    return (a.createdAt ?? '').localeCompare(b.createdAt ?? '');
  });

  for (const credit of credits) {
    if (credit.type === 'payment') {
      applyToObligations(credit.amount, credit.date);
    } else {
      // Waiver first covers unpaid manual charges dated on/before the waiver date
      let left = applyToObligations(credit.amount, credit.date, credit.date);
      // Next cover auto late fees accrued up to waiver date on EMIs unpaid at waiver date
      if (left > MONEY_EPS) {
        let accruedFee = 0;
        for (let i = 0; i < schedule.length; i++) {
          const inst = schedule[i];
          const ob = emiObs[i];
          const asOf = ob.paidOn && ob.paidOn <= credit.date ? ob.paidOn : credit.date;
          if (inst.dueDate < asOf || ob.paidOn) {
            accruedFee += lateFeeFor(loan, inst, asOf).fee;
          }
        }
        const remainingAccrued = Math.max(0, roundMoney(accruedFee - waivedLateFees));
        const feeCover = Math.min(left, remainingAccrued);
        waivedLateFees = roundMoney(waivedLateFees + feeCover);
        left = roundMoney(left - feeCover);
      }
      // Finally apply remaining surplus waiver to unpaid EMIs as of waiver date
      if (left > MONEY_EPS) {
        applyToObligations(left, credit.date);
      }
    }
  }

  // Compute final auto late fees using actual settlement dates (or feeDay if still unpaid)
  const fees = schedule.map((inst, i) => {
    const ob = emiObs[i];
    if (inst.dueDate >= feeDay && !ob.paidOn) {
      return { fee: 0, daysLate: 0 };
    }
    return lateFeeFor(loan, inst, ob.paidOn ?? feeDay);
  });

  const autoLateFees = roundMoney(fees.reduce((s, f) => s + f.fee, 0));
  const chargesTotal = roundMoney(manualCharges + autoLateFees);
  const balance = roundMoney(terms.totalPayable + chargesTotal - paidTotal - waivedTotal);
  const outstanding = balance <= MONEY_EPS ? 0 : balance;
  const closed = outstanding <= 0;

  const emiPaid = roundMoney(emiObs.reduce((s, ob) => s + ob.paid, 0));
  const emiDue = Math.max(0, roundMoney(terms.totalPayable - emiPaid));
  const chargesDue = closed ? 0 : Math.max(0, roundMoney(outstanding - emiDue));

  const views: ScheduleRow[] = schedule.map((inst, i) => {
    const ob = emiObs[i];
    const settled = ob.paid + MONEY_EPS >= inst.amount;
    const state = settled
      ? 'paid'
      : inst.dueDate < today
        ? 'overdue'
        : inst.dueDate === today
          ? 'due'
          : ob.paid > MONEY_EPS
            ? 'partial'
            : 'upcoming';
    return {
      ...inst,
      paid: ob.paid,
      paidOn: settled ? ob.paidOn : undefined,
      state,
      lateFee: fees[i].fee,
      daysLate: fees[i].daysLate,
    };
  });

  const unpaid = views.filter((v) => v.state !== 'paid');
  const overdue = views.filter((v) => v.state === 'overdue');
  const overdueAmount = closed
    ? 0
    : roundMoney(overdue.reduce((s, v) => s + Math.max(0, v.amount - v.paid), 0));
  const interestReceivable = closed
    ? 0
    : Math.round(
        unpaid.reduce((s, v) => s + (v.amount === 0 ? 0 : v.interest * (1 - v.paid / v.amount)), 0),
      );
  const status = closed
    ? 'closed'
    : loan.seized
      ? 'seized'
      : overdueAmount > 0
        ? 'overdue'
        : 'active';
  const lastCredit = [...payments, ...waivers].sort(byEntryOrder).pop();

  const movements: Array<Omit<LedgerLine, 'balance'>> = [];
  for (const e of mine) {
    if (e.type === 'payment') {
      movements.push({
        id: e.id,
        entryId: e.id,
        date: e.date,
        kind: 'payment',
        debit: 0,
        credit: clean(e.amount),
        label: `Payment · ${e.mode ?? 'Cash'}`,
        detail: [
          e.receiptNo ? `Receipt ${e.receiptNo}` : '',
          e.collectedBy ? `By ${e.collectedBy}` : '',
          e.note,
        ]
          .filter(Boolean)
          .join(' · '),
      });
    } else if (e.type === 'waiver') {
      movements.push({
        id: e.id,
        entryId: e.id,
        date: e.date,
        kind: 'waiver',
        debit: 0,
        credit: clean(e.amount),
        label: 'Waiver',
        detail: e.note,
      });
    } else {
      movements.push({
        id: e.id,
        entryId: e.id,
        date: e.date,
        kind: 'charge',
        debit: clean(e.amount),
        credit: 0,
        label:
          e.chargeKind === 'bounce'
            ? 'Bounce charge'
            : e.chargeKind === 'late'
              ? 'Late fee'
              : 'Other charge',
        detail: e.note,
      });
    }
  }

  for (const v of views) {
    if (v.lateFee > 0) {
      movements.push({
        id: `late-${v.no}`,
        date: addDays(v.dueDate, Math.max(0, Math.round(clean(loan.graceDays))) + 1),
        kind: 'lateFee',
        debit: v.lateFee,
        credit: 0,
        label: `Late fee · EMI ${v.no}`,
        detail: `${v.daysLate} days late`,
      });
    }
  }

  movements.sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return (LEDGER_KIND_ORDER[a.kind] ?? 9) - (LEDGER_KIND_ORDER[b.kind] ?? 9);
  });

  let running = terms.totalPayable;
  const ledger: LedgerLine[] = [
    {
      id: 'opening',
      date: loan.sanctionDate,
      kind: 'opening',
      debit: terms.totalPayable,
      credit: 0,
      balance: running,
      label: 'Opening balance',
      detail: `Principal + interest over ${schedule.length} EMIs`,
    },
    ...movements.map((m) => {
      running = roundMoney(running + m.debit - m.credit);
      return { ...m, balance: running };
    }),
  ];

  return {
    loan,
    terms,
    schedule: views,
    ledger,
    status,
    paidTotal,
    waivedTotal,
    chargesTotal,
    autoLateFees,
    outstanding,
    chargesDue,
    overdueAmount,
    overdueCount: closed ? 0 : overdue.length,
    oldestOverdueDays: closed || overdue.length === 0 ? 0 : daysBetween(overdue[0].dueDate, today),
    pendingCount: closed ? 0 : unpaid.length,
    interestReceivable,
    principalOutstanding: closed ? 0 : Math.max(0, roundMoney(emiDue - interestReceivable)),
    next: closed ? undefined : unpaid[0],
    dueToday: !closed && unpaid.some((v) => v.dueDate === today),
    closedOn: closed ? (lastCredit?.date ?? loan.sanctionDate) : undefined,
  };
}

export function computeAll(state: LedgerState, today: string): LoanView[] {
  const byLoan = new Map<string, LedgerEntry[]>();
  for (const e of state.entries) {
    if (!e || !e.loanId) continue;
    const list = byLoan.get(e.loanId);
    if (list) list.push(e);
    else byLoan.set(e.loanId, [e]);
  }
  return state.loans.map((loan) => computeLoan(loan, byLoan.get(loan.id) ?? [], today));
}

export interface KpiSummary {
  activeLoans: number;
  seizedLoans: number;
  principalDisbursed: number;
  interestReceivable: number;
  collectedThisMonth: number;
  overdueAmount: number;
  overdueLoans: number;
  pendingEmis: number;
  pendingAmount: number;
}

/**
 * Reconciled KPI totals: includes open seized/NPA loans in overdueAmount and
 * pendingAmount so Today, Firm-wise, and Overdue Aging always match.
 */
export function computeKpis(
  views: LoanView[],
  entries: LedgerEntry[],
  firm: FirmId | 'all',
  today: string,
): KpiSummary {
  const scoped = views.filter((v) => firm === 'all' || v.loan.firmId === firm);
  const ids = new Set(scoped.map((v) => v.loan.id));
  const open = scoped.filter((v) => v.status !== 'closed');
  const active = scoped.filter((v) => v.status === 'active' || v.status === 'overdue');
  const seized = scoped.filter((v) => v.status === 'seized');
  const month = monthKey(today);

  return {
    activeLoans: active.length,
    seizedLoans: seized.length,
    principalDisbursed: roundMoney(scoped.reduce((s, v) => s + v.terms.principal, 0)),
    interestReceivable: roundMoney(open.reduce((s, v) => s + v.interestReceivable, 0)),
    collectedThisMonth: roundMoney(
      entries
        .filter((e) => e && e.type === 'payment' && ids.has(e.loanId) && monthKey(e.date) === month)
        .reduce((s, e) => s + clean(e.amount), 0),
    ),
    overdueAmount: roundMoney(open.reduce((s, v) => s + v.overdueAmount, 0)),
    overdueLoans: open.filter((v) => v.overdueAmount > 0).length,
    pendingEmis: open.reduce((s, v) => s + v.pendingCount, 0),
    pendingAmount: roundMoney(open.reduce((s, v) => s + v.outstanding, 0)),
  };
}

export interface FirmSummaryRow {
  firmId: FirmId;
  loans: number;
  activeLoans: number;
  seizedLoans: number;
  disbursed: number;
  collected: number;
  collectedThisMonth: number;
  outstanding: number;
  overdue: number;
}

export function firmSummaries(
  state: LedgerState,
  views: LoanView[],
  today: string,
): FirmSummaryRow[] {
  const firmOf = new Map(state.loans.map((l) => [l.id, l.firmId]));
  const month = monthKey(today);
  return state.firms.map((firm) => {
    const mine = views.filter((v) => v.loan.firmId === firm.id);
    const payments = state.entries.filter(
      (e) => e && e.type === 'payment' && firmOf.get(e.loanId) === firm.id,
    );
    const open = mine.filter((v) => v.status !== 'closed');
    return {
      firmId: firm.id,
      loans: mine.length,
      activeLoans: mine.filter((v) => v.status === 'active' || v.status === 'overdue').length,
      seizedLoans: mine.filter((v) => v.status === 'seized').length,
      disbursed: roundMoney(mine.reduce((s, v) => s + v.terms.principal, 0)),
      collected: roundMoney(payments.reduce((s, e) => s + clean(e.amount), 0)),
      collectedThisMonth: roundMoney(
        payments
          .filter((e) => monthKey(e.date) === month)
          .reduce((s, e) => s + clean(e.amount), 0),
      ),
      outstanding: roundMoney(open.reduce((s, v) => s + v.outstanding, 0)),
      overdue: roundMoney(open.reduce((s, v) => s + v.overdueAmount, 0)),
    };
  });
}

export interface MonthlyRow {
  key: string;
  disbursed: number;
  loans: number;
  collected: number;
  payments: number;
}

export function monthlyReport(
  state: LedgerState,
  firm: FirmId | 'all',
  today: string,
  months = 24,
): MonthlyRow[] {
  const loans = state.loans.filter((l) => firm === 'all' || l.firmId === firm);
  const ids = new Set(loans.map((l) => l.id));
  const rows = new Map<string, MonthlyRow>();
  const start = monthKey(today);
  for (let i = 0; i < months; i++) {
    const key = monthKey(addMonths(`${start}-01`, -i));
    rows.set(key, { key, disbursed: 0, loans: 0, collected: 0, payments: 0 });
  }
  for (const loan of loans) {
    const row = rows.get(monthKey(loan.sanctionDate));
    if (!row) continue;
    row.disbursed = roundMoney(row.disbursed + computeTerms(loan).principal);
    row.loans += 1;
  }
  for (const e of state.entries) {
    if (!e || e.type !== 'payment' || !ids.has(e.loanId)) continue;
    const row = rows.get(monthKey(e.date));
    if (!row) continue;
    row.collected = roundMoney(row.collected + clean(e.amount));
    row.payments += 1;
  }
  return [...rows.values()];
}

export interface AgingBucket {
  label: string;
  loans: number;
  amount: number;
  views: LoanView[];
}

export function agingReport(views: LoanView[], firm: FirmId | 'all'): AgingBucket[] {
  const buckets: AgingBucket[] = [
    { label: '1–30 days', loans: 0, amount: 0, views: [] },
    { label: '31–60 days', loans: 0, amount: 0, views: [] },
    { label: '61–90 days', loans: 0, amount: 0, views: [] },
    { label: 'Over 90 days', loans: 0, amount: 0, views: [] },
  ];
  for (const v of views) {
    if (firm !== 'all' && v.loan.firmId !== firm) continue;
    if (v.status === 'closed' || v.overdueAmount <= 0) continue;
    const d = v.oldestOverdueDays;
    const bucket = buckets[d <= 30 ? 0 : d <= 60 ? 1 : d <= 90 ? 2 : 3];
    bucket.loans += 1;
    bucket.amount = roundMoney(bucket.amount + v.overdueAmount);
    bucket.views.push(v);
  }
  return buckets;
}

export interface ExpiryAlert {
  loanId: string;
  loanNo: string;
  customerId: string;
  firmId: FirmId;
  rcNumber: string;
  docType: 'Insurance' | 'Permit' | 'Fitness';
  expiryDate: string;
  daysLeft: number;
}

export function getExpiryAlerts(
  views: LoanView[],
  firm: FirmId | 'all',
  today: string,
  withinDays = 30,
): ExpiryAlert[] {
  const alerts: ExpiryAlert[] = [];
  for (const v of views) {
    if (v.status === 'closed') continue;
    if (firm !== 'all' && v.loan.firmId !== firm) continue;
    const veh = v.loan.vehicle;
    const checks: Array<['Insurance' | 'Permit' | 'Fitness', string | undefined]> = [
      ['Insurance', veh.insuranceExpiry],
      ['Permit', veh.permitExpiry],
      ['Fitness', veh.fitnessExpiry],
    ];
    for (const [docType, expiryDate] of checks) {
      if (!expiryDate) continue;
      const daysLeft = daysBetween(today, expiryDate);
      if (daysLeft <= withinDays) {
        alerts.push({
          loanId: v.loan.id,
          loanNo: v.loan.loanNo,
          customerId: v.loan.customerId,
          firmId: v.loan.firmId,
          rcNumber: veh.rcNumber,
          docType,
          expiryDate,
          daysLeft,
        });
      }
    }
  }
  return alerts.sort((a, b) => a.daysLeft - b.daysLeft);
}

export function matchesSearch(query: string, loan: Loan, customer?: Customer): boolean {
  const q = query.trim().toLowerCase().replace(/\s+/g, '');
  if (!q) return true;
  return [
    customer?.name,
    customer?.phone,
    loan.vehicle.rcNumber,
    loan.vehicle.chassisNumber,
    loan.vehicle.engineNumber,
    loan.loanNo,
  ]
    .map((s) => (s ?? '').toLowerCase().replace(/\s+/g, ''))
    .join('|')
    .includes(q);
}
