import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { Customer, Firm, LedgerState, LoanView, ReportTab } from '../types';
import { agingReport, firmSummaries, monthlyReport } from '../lib/finance';
import { fmtDate, inr, monthLabel, parseDate, PAYMENT_MODES, roundMoney } from '../lib/format';
import { Field, FirmFilter, KpiTile, RcPlate, StatusText, TableWrap } from './ui';

export function ReportsView({
  state,
  views,
  reportTab,
  firmFilter,
  today,
  onReportTab,
  onFirmFilter,
  onOpenLoan,
  onOpenNoc,
  getCustomer,
  getFirm,
}: {
  state: LedgerState;
  views: LoanView[];
  reportTab: ReportTab;
  firmFilter: string;
  today: string;
  onReportTab: (tab: ReportTab) => void;
  onFirmFilter: (firmId: string) => void;
  onOpenLoan: (loanId: string) => void;
  onOpenNoc: (loanId: string) => void;
  getCustomer: (id: string) => Customer;
  getFirm: (id: string) => Firm;
}) {
  const summaries = firmSummaries(state, views, today);
  const sum = (key: 'loans' | 'activeLoans' | 'seizedLoans' | 'disbursed' | 'collected' | 'collectedThisMonth' | 'outstanding' | 'overdue') =>
    summaries.reduce((acc, row) => acc + row[key], 0);

  const monthlyRows = monthlyReport(state, firmFilter, today, 24).filter(
    (r, i) => i < 12 || r.disbursed > 0 || r.collected > 0,
  );
  const agingBuckets = agingReport(views, firmFilter);
  const closedLoans = views.filter((v) => v.status === 'closed');

  const [cashbookDateInput, setCashbookDateInput] = useState(() => fmtDate(today));
  const cashbookDate = parseDate(cashbookDateInput) ?? today;

  const loanMap = new Map(state.loans.map((l) => [l.id, l]));
  const cashbookEntries = state.entries
    .filter((e) => {
      if (e.type !== 'payment' || e.date !== cashbookDate) return false;
      const loan = loanMap.get(e.loanId);
      if (!loan) return false;
      return firmFilter === 'all' || loan.firmId === firmFilter;
    })
    .sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));

  const cashbookTotal = roundMoney(cashbookEntries.reduce((s, e) => s + e.amount, 0));
  const modeTotals = PAYMENT_MODES.map((mode) => ({
    mode,
    count: cashbookEntries.filter((e) => (e.mode ?? 'Cash') === mode).length,
    amount: roundMoney(
      cashbookEntries
        .filter((e) => (e.mode ?? 'Cash') === mode)
        .reduce((s, e) => s + e.amount, 0),
    ),
  }));

  const staffTotalsMap = new Map<string, { count: number; amount: number }>();
  for (const e of cashbookEntries) {
    const key = e.collectedBy?.trim() || 'Unassigned';
    const prev = staffTotalsMap.get(key) ?? { count: 0, amount: 0 };
    staffTotalsMap.set(key, {
      count: prev.count + 1,
      amount: roundMoney(prev.amount + e.amount),
    });
  }
  const staffTotals = [...staffTotalsMap.entries()].sort((a, b) => b[1].amount - a[1].amount);

  const printCashbook = () => {
    document.body.classList.add('printing-doc');
    window.print();
    window.setTimeout(() => document.body.classList.remove('printing-doc'), 400);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Reports</h1>
      </div>

      <div
        role="tablist"
        aria-label="Report type"
        className="inline-flex flex-wrap p-1 rounded-lg bg-neutral-200/70 dark:bg-neutral-800/80"
      >
        {(
          [
            ['firms', 'Firm-wise'],
            ['cashbook', 'Cashbook'],
            ['monthly', 'Monthly'],
            ['aging', 'Overdue aging'],
            ['noc', 'NOC letters'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={reportTab === key}
            onClick={() => onReportTab(key)}
            className={`px-4 py-2 min-h-[38px] text-sm font-medium rounded-md whitespace-nowrap cursor-pointer transition-colors ${
              reportTab === key
                ? 'bg-white dark:bg-neutral-950 text-[#121212] dark:text-white shadow-xs'
                : 'text-neutral-600 dark:text-neutral-300 hover:text-[#121212] dark:hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {reportTab === 'firms' && (
        <div className="space-y-3">
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            Outstanding and overdue totals include open NPA / seized loans so all reports match the Today screen.
          </p>
          <TableWrap>
            <table className="w-full text-sm border-collapse min-w-[740px]">
              <thead>
                <tr className="border-b border-neutral-200 dark:border-neutral-800 text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                  <th className="py-3 px-4 text-left">Firm</th>
                  <th className="py-3 px-4 text-right">Loans</th>
                  <th className="py-3 px-4 text-right">Active</th>
                  <th className="py-3 px-4 text-right">Seized</th>
                  <th className="py-3 px-4 text-right">Disbursed</th>
                  <th className="py-3 px-4 text-right">Collected</th>
                  <th className="py-3 px-4 text-right">This month</th>
                  <th className="py-3 px-4 text-right">Outstanding</th>
                  <th className="py-3 px-4 text-right">Overdue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {summaries.map((r) => (
                  <tr key={r.firmId} className="hover:bg-neutral-50 dark:hover:bg-neutral-900/50">
                    <td className="py-3 px-4 font-semibold">{getFirm(r.firmId).name}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{r.loans}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{r.activeLoans}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{r.seizedLoans}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{inr(r.disbursed)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{inr(r.collected)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{inr(r.collectedThisMonth)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{inr(r.outstanding)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {r.overdue > 0 ? (
                        <span className="text-[#b3261e] dark:text-[#ff8a7a] font-semibold">
                          {inr(r.overdue)}
                        </span>
                      ) : (
                        inr(0)
                      )}
                    </td>
                  </tr>
                ))}
                <tr className="border-t-2 border-[#121212] dark:border-neutral-500 font-bold bg-neutral-50 dark:bg-neutral-900/50">
                  <td className="py-3 px-4">All firms</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{sum('loans')}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{sum('activeLoans')}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{sum('seizedLoans')}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{inr(sum('disbursed'))}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{inr(sum('collected'))}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{inr(sum('collectedThisMonth'))}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{inr(sum('outstanding'))}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{inr(sum('overdue'))}</td>
                </tr>
              </tbody>
            </table>
          </TableWrap>
        </div>
      )}

      {reportTab === 'cashbook' && (
        <div className="space-y-4">
          {createPortal(
            <div className="print-doc-portal hidden print:block p-8 font-sans text-[#111]">
              <div className="print-only-sheet max-w-3xl mx-auto space-y-4">
                <div className="bg-[#ffc61a] border-2 border-[#111] rounded-lg px-5 py-3 flex justify-between items-center">
                  <div>
                    <h1 className="text-xl font-bold">Daily Cashbook / Collection Sheet</h1>
                    <p className="text-xs">
                      {fmtDate(cashbookDate)} · {firmFilter === 'all' ? 'All firms' : getFirm(firmFilter).name}
                    </p>
                  </div>
                  <div className="text-right font-mono font-bold text-2xl">{inr(cashbookTotal)}</div>
                </div>
                <div className="grid grid-cols-4 gap-2 text-xs border border-neutral-300 rounded p-3">
                  {modeTotals.map((m) => (
                    <div key={m.mode}>
                      <div className="text-neutral-600">{m.mode} ({m.count})</div>
                      <div className="font-mono font-bold text-sm">{inr(m.amount)}</div>
                    </div>
                  ))}
                </div>
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b-2 border-[#111] text-left">
                      <th className="py-2">Receipt</th>
                      <th className="py-2">Loan</th>
                      <th className="py-2">Customer</th>
                      <th className="py-2">Firm</th>
                      <th className="py-2">Mode</th>
                      <th className="py-2">Collected by</th>
                      <th className="py-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cashbookEntries.map((e) => {
                      const loan = loanMap.get(e.loanId);
                      return (
                        <tr key={e.id} className="border-b border-neutral-300">
                          <td className="py-1.5 font-mono">{e.receiptNo ?? '-'}</td>
                          <td className="py-1.5 font-mono">{loan?.loanNo ?? '-'}</td>
                          <td className="py-1.5">{loan ? getCustomer(loan.customerId).name : '-'}</td>
                          <td className="py-1.5">{loan ? getFirm(loan.firmId).name : '-'}</td>
                          <td className="py-1.5">{e.mode ?? 'Cash'}</td>
                          <td className="py-1.5">{e.collectedBy || '-'}</td>
                          <td className="py-1.5 text-right font-mono font-semibold">{inr(e.amount)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>,
            document.body,
          )}

          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-44">
                <Field
                  label="Date (DD/MM/YYYY)"
                  value={cashbookDateInput}
                  onChange={setCashbookDateInput}
                  placeholder="DD/MM/YYYY"
                />
              </div>
              <button
                type="button"
                onClick={() => setCashbookDateInput(fmtDate(today))}
                className="px-3 py-2 min-h-[44px] rounded-lg border border-neutral-300 dark:border-neutral-700 text-sm font-medium hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
              >
                Today
              </button>
              <FirmFilter firms={state.firms} value={firmFilter} onChange={onFirmFilter} />
            </div>
            <button
              type="button"
              onClick={printCashbook}
              className="px-4 py-2 min-h-[44px] rounded-lg bg-[#121212] text-white dark:bg-[#ffc61a] dark:text-[#121212] text-sm font-semibold hover:opacity-90 cursor-pointer whitespace-nowrap"
            >
              Print cashbook
            </button>
          </div>

          <section className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <KpiTile
              label="Total collected"
              value={inr(cashbookTotal)}
              sub={`${cashbookEntries.length} receipt${cashbookEntries.length === 1 ? '' : 's'}`}
              tone="hero"
            />
            {modeTotals.map((m) => (
              <KpiTile
                key={m.mode}
                label={m.mode}
                value={inr(m.amount)}
                sub={`${m.count} payment${m.count === 1 ? '' : 's'}`}
              />
            ))}
          </section>

          {staffTotals.length > 0 && (
            <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171719] p-4">
              <h2 className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 mb-2">
                Collection by staff / agent
              </h2>
              <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
                {staffTotals.map(([name, info]) => (
                  <div key={name} className="flex items-baseline gap-2">
                    <span className="font-semibold">{name}</span>
                    <span className="font-mono tabular-nums">{inr(info.amount)}</span>
                    <span className="text-xs text-neutral-500">({info.count})</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {cashbookEntries.length > 0 ? (
            <TableWrap>
              <table className="w-full text-sm border-collapse min-w-[680px]">
                <thead>
                  <tr className="border-b border-neutral-200 dark:border-neutral-800 text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                    <th className="py-3 px-4 text-left">Receipt</th>
                    <th className="py-3 px-4 text-left">Customer</th>
                    <th className="py-3 px-4 text-left">Loan</th>
                    <th className="py-3 px-4 text-left">Firm</th>
                    <th className="py-3 px-4 text-left">Mode</th>
                    <th className="py-3 px-4 text-left">Collected by</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                  {cashbookEntries.map((e) => {
                    const loan = loanMap.get(e.loanId);
                    return (
                      <tr
                        key={e.id}
                        onClick={() => loan && onOpenLoan(loan.id)}
                        className="cursor-pointer hover:bg-neutral-50 dark:hover:bg-neutral-900/60"
                      >
                        <td className="py-2.5 px-4 font-mono text-xs">{e.receiptNo ?? '-'}</td>
                        <td className="py-2.5 px-4 font-semibold">
                          {loan ? getCustomer(loan.customerId).name : '-'}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-xs">{loan?.loanNo ?? '-'}</td>
                        <td className="py-2.5 px-4">{loan ? getFirm(loan.firmId).name : '-'}</td>
                        <td className="py-2.5 px-4">{e.mode ?? 'Cash'}</td>
                        <td className="py-2.5 px-4 text-neutral-600 dark:text-neutral-300">
                          {e.collectedBy || '-'}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono font-semibold tabular-nums">
                          {inr(e.amount)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableWrap>
          ) : (
            <div className="rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#171719] p-10 text-center text-sm text-neutral-500">
              No payments recorded on {fmtDate(cashbookDate)}
              {firmFilter === 'all' ? '' : ` for ${getFirm(firmFilter).name}`}.
            </div>
          )}
        </div>
      )}

      {reportTab === 'monthly' && (
        <div className="space-y-4">
          <FirmFilter firms={state.firms} value={firmFilter} onChange={onFirmFilter} />
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            Disbursement is counted in the month of the sanction date; collection is counted in the month of each payment date.
          </p>
          <TableWrap>
            <table className="w-full text-sm border-collapse min-w-[540px]">
              <thead>
                <tr className="border-b border-neutral-200 dark:border-neutral-800 text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                  <th className="py-3 px-4 text-left">Month</th>
                  <th className="py-3 px-4 text-right">Loans given</th>
                  <th className="py-3 px-4 text-right">Disbursed</th>
                  <th className="py-3 px-4 text-right">Payments</th>
                  <th className="py-3 px-4 text-right">Collected</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {monthlyRows.map((r) => (
                  <tr key={r.key} className="hover:bg-neutral-50 dark:hover:bg-neutral-900/50">
                    <td className="py-2.5 px-4 font-semibold">{monthLabel(r.key)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{r.loans}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{inr(r.disbursed)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{r.payments}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{inr(r.collected)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </div>
      )}

      {reportTab === 'aging' && (
        <div className="space-y-5">
          <FirmFilter firms={state.firms} value={firmFilter} onChange={onFirmFilter} />
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {agingBuckets.map((b) => (
              <KpiTile
                key={b.label}
                label={b.label}
                value={inr(b.amount)}
                sub={`${b.loans} loan${b.loans === 1 ? '' : 's'}`}
                tone={b.amount > 0 ? 'danger' : 'default'}
              />
            ))}
          </section>

          {agingBuckets.some((b) => b.loans > 0) ? (
            agingBuckets
              .filter((b) => b.loans > 0)
              .map((b) => (
                <div key={b.label} className="space-y-2">
                  <h2 className="text-base font-bold">{b.label}</h2>
                  <TableWrap>
                    <table className="w-full text-sm border-collapse min-w-[540px]">
                      <thead>
                        <tr className="border-b border-neutral-200 dark:border-neutral-800 text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                          <th className="py-3 px-4 text-left">Customer</th>
                          <th className="py-3 px-4 text-left">Loan</th>
                          <th className="py-3 px-4 text-left">Firm</th>
                          <th className="py-3 px-4 text-right">Days late</th>
                          <th className="py-3 px-4 text-right">Overdue</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                        {[...b.views]
                          .sort((x, y) => y.oldestOverdueDays - x.oldestOverdueDays)
                          .map((v) => (
                            <tr
                              key={v.loan.id}
                              onClick={() => onOpenLoan(v.loan.id)}
                              className="cursor-pointer hover:bg-neutral-50 dark:hover:bg-neutral-900/60"
                            >
                              <td className="py-3 px-4 font-semibold">{getCustomer(v.loan.customerId).name}</td>
                              <td className="py-3 px-4">
                                <div className="font-mono text-xs font-semibold">{v.loan.loanNo}</div>
                                <StatusText status={v.status} sample={v.loan.sample} />
                              </td>
                              <td className="py-3 px-4">{getFirm(v.loan.firmId).name}</td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums">
                                {v.oldestOverdueDays}
                              </td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums text-[#b3261e] dark:text-[#ff8a7a] font-semibold">
                                {inr(v.overdueAmount)}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </TableWrap>
                </div>
              ))
          ) : (
            <div className="rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#171719] p-10 text-center text-sm text-neutral-500">
              No overdue loans.
            </div>
          )}
        </div>
      )}

      {reportTab === 'noc' && (
        <div className="space-y-3">
          {closedLoans.length > 0 ? (
            <>
              <p className="text-sm text-neutral-500 dark:text-neutral-400">
                Closed loans. Open one to print, copy, or send its No Objection Certificate.
              </p>
              <TableWrap>
                <table className="w-full text-sm border-collapse min-w-[540px]">
                  <thead>
                    <tr className="border-b border-neutral-200 dark:border-neutral-800 text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                      <th className="py-3 px-4 text-left">Customer</th>
                      <th className="py-3 px-4 text-left">Loan</th>
                      <th className="py-3 px-4 text-left">Vehicle</th>
                      <th className="py-3 px-4 text-left">Closed on</th>
                      <th className="py-3 px-4 text-right"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                    {closedLoans.map((v) => (
                      <tr key={v.loan.id} className="hover:bg-neutral-50 dark:hover:bg-neutral-900/50">
                        <td className="py-3 px-4 font-semibold">{getCustomer(v.loan.customerId).name}</td>
                        <td className="py-3 px-4">
                          <span className="font-mono text-xs">{v.loan.loanNo}</span> · {getFirm(v.loan.firmId).name}
                        </td>
                        <td className="py-3 px-4">
                          <RcPlate value={v.loan.vehicle.rcNumber} />
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums">{fmtDate(v.closedOn)}</td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => onOpenNoc(v.loan.id)}
                            className="px-3.5 py-2 min-h-[38px] rounded-lg bg-[#121212] text-white dark:bg-[#ffc61a] dark:text-[#121212] text-xs font-semibold hover:opacity-90 cursor-pointer whitespace-nowrap"
                          >
                            NOC letter
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
            </>
          ) : (
            <div className="rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#171719] p-10 text-center text-sm text-neutral-500">
              No loan is closed yet. An NOC letter becomes available once a loan is fully repaid.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
