import type { Customer, EntryType, Firm, LoanSegment, LoanView, Vehicle } from '../types';
import { fillReminder, resolveFirmTemplate } from '../lib/documents';
import { canDial, daysBetween, fmtDate, fmtDateTime, inr, METHOD_LABEL, phoneDigits, waLink } from '../lib/format';
import { InfoList, KpiTile, RcPlate, StatusText, TableWrap } from './ui';

function scheduleStateLabel(state: string, daysLate: number, paidOn?: string): string {
  if (state === 'paid') return `Paid ${fmtDate(paidOn)}`;
  if (state === 'partial') return daysLate > 0 ? `Part paid · ${daysLate} days late` : 'Part paid';
  if (state === 'overdue') return `Overdue · ${daysLate} days`;
  if (state === 'due') return 'Due today';
  return 'Upcoming';
}

export function LoanDetail({
  view,
  customer,
  firm,
  reminderTemplate,
  segment,
  today,
  onSegment,
  onBack,
  onOpenEntry,
  onOpenReceipt,
  onOpenNoc,
  onOpenForeclosure,
  onRenewLoan,
  onMarkReminded,
  onUpdateCompliance,
  onDeleteEntry,
  onToggleSeize,
  onSettle,
  onOpenCustomer,
  onEditLoan,
  onDeleteLoan,
}: {
  view: LoanView;
  customer: Customer;
  firm: Firm;
  reminderTemplate: string;
  segment: LoanSegment;
  today: string;
  onSegment: (seg: LoanSegment) => void;
  onBack: () => void;
  onOpenEntry: (type: EntryType) => void;
  onOpenReceipt: (entryId: string) => void;
  onOpenNoc: () => void;
  onOpenForeclosure: () => void;
  onRenewLoan: () => void;
  onMarkReminded: () => void;
  onUpdateCompliance: (patch: Partial<Vehicle>) => void;
  onDeleteEntry: (entryId: string) => void;
  onToggleSeize: () => void;
  onSettle: () => void;
  onOpenCustomer: () => void;
  onEditLoan: () => void;
  onDeleteLoan: () => void;
}) {
  const l = view.loan;
  const closed = view.status === 'closed';
  const msg = fillReminder(resolveFirmTemplate(firm, reminderTemplate), view, customer, firm, today);
  const fmtExpiry = (iso?: string) => {
    if (!iso) return '';
    const d = daysBetween(today, iso);
    if (d < 0) return `${fmtDate(iso)} (Expired ${Math.abs(d)}d ago)`;
    if (d <= 30) return `${fmtDate(iso)} (${d}d left)`;
    return fmtDate(iso);
  };

  return (
    <div className="space-y-5">
      <button
        type="button"
        onClick={onBack}
        className="text-sm font-medium text-neutral-500 dark:text-neutral-400 hover:text-[#121212] dark:hover:text-white min-h-[40px] cursor-pointer"
      >
        ← Back to loans
      </button>

      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">{customer.name}</h1>
        <div className="flex flex-wrap items-center gap-2 mt-2 text-sm text-neutral-500 dark:text-neutral-400">
          <RcPlate value={l.vehicle.rcNumber} />
          <span className="font-mono text-xs">{l.loanNo}</span>
          <span aria-hidden="true">·</span>
          <span>{firm.name}</span>
          {l.vehicle.makeModel && (
            <>
              <span aria-hidden="true">·</span>
              <span>{l.vehicle.makeModel}</span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <StatusText status={view.status} sample={l.sample} />
        </div>
      </div>

      <section className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <KpiTile label="Outstanding" value={inr(view.outstanding)} tone="hero" />
        <KpiTile
          label="Overdue"
          value={inr(view.overdueAmount)}
          tone={view.overdueAmount > 0 ? 'danger' : 'default'}
        />
        <KpiTile label="Received so far" value={inr(view.paidTotal)} />
        <KpiTile label="Monthly EMI" value={inr(view.terms.emi)} />
        <KpiTile
          label="Next due"
          value={view.next ? fmtDate(view.next.dueDate) : closed ? fmtDate(view.closedOn) : '-'}
          sub={closed ? 'Closed' : undefined}
        />
        <KpiTile label="Charges due" value={inr(view.chargesDue)} />
      </section>

      <div className="flex flex-wrap items-center gap-2">
        {closed ? (
          <button
            type="button"
            onClick={onOpenNoc}
            className="px-4 py-2 min-h-[42px] rounded-lg bg-[#121212] text-white dark:bg-[#ffc61a] dark:text-[#121212] text-sm font-semibold hover:opacity-90 cursor-pointer whitespace-nowrap"
          >
            NOC / closure letter
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onOpenEntry('payment')}
            className="px-4 py-2 min-h-[42px] rounded-lg bg-[#121212] text-white dark:bg-[#ffc61a] dark:text-[#121212] text-sm font-semibold hover:opacity-90 cursor-pointer whitespace-nowrap"
          >
            Record payment
          </button>
        )}
        {canDial(customer.phone) && (
          <>
            <a
              href={`tel:+91${phoneDigits(customer.phone)}`}
              className="px-4 py-2 min-h-[42px] inline-flex items-center rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#171719] text-sm font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 whitespace-nowrap"
            >
              Call
            </a>
            {!closed && (
              <a
                href={waLink(customer.phone, msg)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={onMarkReminded}
                className="px-4 py-2 min-h-[42px] inline-flex items-center rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#171719] text-sm font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 whitespace-nowrap"
              >
                WhatsApp reminder
              </a>
            )}
          </>
        )}
        {!closed && (
          <>
            <button
              type="button"
              onClick={() => onOpenEntry('charge')}
              className="px-3.5 py-2 min-h-[42px] rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#171719] text-sm font-medium hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer whitespace-nowrap"
            >
              Add charge
            </button>
            <button
              type="button"
              onClick={() => onOpenEntry('waiver')}
              className="px-3.5 py-2 min-h-[42px] rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#171719] text-sm font-medium hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer whitespace-nowrap"
            >
              Waiver
            </button>
            <button
              type="button"
              onClick={onOpenForeclosure}
              className="px-3.5 py-2 min-h-[42px] rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#171719] text-sm font-medium hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer whitespace-nowrap"
            >
              Foreclosure quote
            </button>
            <button
              type="button"
              onClick={onToggleSeize}
              className="px-3.5 py-2 min-h-[42px] rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#171719] text-sm font-medium hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer whitespace-nowrap"
            >
              {l.seized ? 'Release vehicle' : 'Mark NPA / seized'}
            </button>
            <button
              type="button"
              onClick={onSettle}
              className="px-3.5 py-2 min-h-[42px] rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#171719] text-sm font-medium hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer whitespace-nowrap"
            >
              Settle and close
            </button>
          </>
        )}
        <button
          type="button"
          onClick={onRenewLoan}
          className="px-3.5 py-2 min-h-[42px] rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#171719] text-sm font-medium hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer whitespace-nowrap"
        >
          Renew / Top-up
        </button>
        <button
          type="button"
          onClick={onOpenCustomer}
          className="px-3.5 py-2 min-h-[42px] rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#171719] text-sm font-medium hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer whitespace-nowrap"
        >
          Customer ledger
        </button>
        <button
          type="button"
          onClick={onEditLoan}
          className="px-3.5 py-2 min-h-[42px] rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#171719] text-sm font-medium hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer whitespace-nowrap"
        >
          Edit
        </button>
        <button
          type="button"
          onClick={onDeleteLoan}
          className="px-3.5 py-2 min-h-[42px] rounded-lg border border-[#b3261e]/50 text-[#b3261e] dark:text-[#ff8a7a] bg-white dark:bg-[#171719] text-sm font-medium hover:bg-[#fdecea] dark:hover:bg-[#3a1714] cursor-pointer whitespace-nowrap"
        >
          Delete
        </button>
      </div>

      {l.lastReminderSentAt && (
        <p className="text-xs text-neutral-500 dark:text-neutral-400">
          Last reminder sent: {fmtDateTime(l.lastReminderSentAt)}
        </p>
      )}

      <div
        role="tablist"
        aria-label="Loan sections"
        className="inline-flex p-1 rounded-lg bg-neutral-200/70 dark:bg-neutral-800/80"
      >
        {(
          [
            ['schedule', 'EMI schedule'],
            ['ledger', 'Ledger'],
            ['details', 'Details'],
          ] as const
        ).map(([s, label]) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={segment === s}
            onClick={() => onSegment(s)}
            className={`px-4 py-2 min-h-[38px] text-sm font-medium rounded-md whitespace-nowrap cursor-pointer transition-colors ${
              segment === s
                ? 'bg-white dark:bg-neutral-950 text-[#121212] dark:text-white shadow-xs'
                : 'text-neutral-600 dark:text-neutral-300 hover:text-[#121212] dark:hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {segment === 'schedule' && (
        <TableWrap>
          <table className="w-full text-sm border-collapse min-w-[680px]">
            <thead>
              <tr className="border-b border-neutral-200 dark:border-neutral-800 text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                <th className="py-3 px-4 text-left">No.</th>
                <th className="py-3 px-4 text-left">Due date</th>
                <th className="py-3 px-4 text-right">EMI</th>
                <th className="py-3 px-4 text-right">Principal</th>
                <th className="py-3 px-4 text-right">Interest</th>
                <th className="py-3 px-4 text-right">Paid</th>
                <th className="py-3 px-4 text-right">Late fee</th>
                <th className="py-3 px-4 text-left">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {view.schedule.map((inst) => {
                const stCls =
                  inst.state === 'paid'
                    ? 'text-[#0b6b3a] dark:text-[#5fd08f] font-semibold'
                    : inst.state === 'overdue' || inst.state === 'partial'
                      ? 'text-[#b3261e] dark:text-[#ff8a7a] font-semibold'
                      : inst.state === 'due'
                        ? 'text-[#121212] dark:text-[#ffc61a] font-semibold'
                        : 'text-neutral-500 dark:text-neutral-400';
                return (
                  <tr key={inst.no} className="hover:bg-neutral-50 dark:hover:bg-neutral-900/50">
                    <td className="py-2.5 px-4 font-mono tabular-nums">{inst.no}</td>
                    <td className="py-2.5 px-4 font-mono tabular-nums">{fmtDate(inst.dueDate)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{inr(inst.amount)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{inr(inst.principal)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{inr(inst.interest)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {inst.paid > 0 ? inr(inst.paid) : '-'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {inst.lateFee > 0 ? inr(inst.lateFee) : '-'}
                    </td>
                    <td className={`py-2.5 px-4 whitespace-nowrap ${stCls}`}>
                      {scheduleStateLabel(inst.state, inst.daysLate, inst.paidOn)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      )}

      {segment === 'ledger' && (
        <TableWrap>
          <table className="w-full text-sm border-collapse min-w-[680px]">
            <thead>
              <tr className="border-b border-neutral-200 dark:border-neutral-800 text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                <th className="py-3 px-4 text-left">Date</th>
                <th className="py-3 px-4 text-left">Particulars</th>
                <th className="py-3 px-4 text-right">Debit</th>
                <th className="py-3 px-4 text-right">Credit</th>
                <th className="py-3 px-4 text-right">Balance</th>
                <th className="py-3 px-4 text-right"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {view.ledger.map((row) => (
                <tr key={row.id} className="hover:bg-neutral-50 dark:hover:bg-neutral-900/50">
                  <td className="py-2.5 px-4 font-mono tabular-nums whitespace-nowrap">
                    {fmtDate(row.date)}
                  </td>
                  <td className="py-2.5 px-4">
                    <div className="font-semibold">{row.label}</div>
                    {row.detail && (
                      <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                        {row.detail}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                    {row.debit > 0 ? inr(row.debit) : '-'}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                    {row.credit > 0 ? (
                      <span className="text-[#0b6b3a] dark:text-[#5fd08f] font-semibold">
                        {inr(row.credit)}
                      </span>
                    ) : (
                      '-'
                    )}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                    {inr(row.balance)}
                  </td>
                  <td className="py-2.5 px-4 text-right whitespace-nowrap">
                    {row.entryId && (
                      <div className="inline-flex items-center gap-1.5">
                        {row.kind === 'payment' && (
                          <button
                            type="button"
                            onClick={() => onOpenReceipt(row.entryId!)}
                            className="px-2.5 py-1.5 min-h-[34px] rounded-md border border-neutral-300 dark:border-neutral-700 text-xs font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                          >
                            Receipt
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onDeleteEntry(row.entryId!)}
                          className="px-2.5 py-1.5 min-h-[34px] rounded-md border border-neutral-300 dark:border-neutral-700 text-xs font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                        >
                          Delete
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}

      {segment === 'details' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171719] p-5">
            <h3 className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 mb-2">
              Customer
            </h3>
            <InfoList
              pairs={[
                ['Name', customer.name],
                ['Phone', customer.phone],
                [`${customer.idType} (last 4)`, customer.idLast4 ? `XXXX ${customer.idLast4}` : ''],
                ['Address', customer.address],
                ['Guarantor', customer.guarantorName],
                ['Guarantor phone', customer.guarantorPhone],
                ['Guarantor address', customer.guarantorAddress],
                ['Photo / document notes', customer.documentNotes],
              ]}
            />
          </section>

          <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171719] p-5 space-y-3">
            <h3 className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
              Vehicle &amp; compliance
            </h3>
            <InfoList
              pairs={[
                ['Make / model', l.vehicle.makeModel],
                ['RC number', l.vehicle.rcNumber],
                ['Chassis number', l.vehicle.chassisNumber],
                ['Engine number', l.vehicle.engineNumber],
                ['Showroom / dealer', l.vehicle.dealerName],
                [
                  'Hypothecation',
                  { pending: 'Pending', marked: 'Marked on RC', released: 'Released' }[
                    l.vehicle.hypothecation
                  ],
                ],
                ['Insurance expiry', fmtExpiry(l.vehicle.insuranceExpiry)],
                ['Permit expiry', fmtExpiry(l.vehicle.permitExpiry)],
                ['Fitness expiry', fmtExpiry(l.vehicle.fitnessExpiry)],
                ['Form 35 date', l.vehicle.form35Date ? fmtDate(l.vehicle.form35Date) : ''],
              ]}
            />
            <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800 space-y-2">
              <div className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                Form 35 / HP release checklist
              </div>
              <div className="flex flex-col gap-1.5 text-sm">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(l.vehicle.form35Issued)}
                    onChange={(e) =>
                      onUpdateCompliance({
                        form35Issued: e.target.checked,
                        ...(e.target.checked && !l.vehicle.form35Date ? { form35Date: today } : {}),
                      })
                    }
                    className="w-4 h-4 accent-[#121212] dark:accent-[#ffc61a]"
                  />
                  Form 35 issued
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(l.vehicle.rcReceived)}
                    onChange={(e) => onUpdateCompliance({ rcReceived: e.target.checked })}
                    className="w-4 h-4 accent-[#121212] dark:accent-[#ffc61a]"
                  />
                  Original RC received / verified
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(l.vehicle.nokVerified)}
                    onChange={(e) =>
                      onUpdateCompliance({
                        nokVerified: e.target.checked,
                        ...(e.target.checked ? { hypothecation: 'released' } : {}),
                      })
                    }
                    className="w-4 h-4 accent-[#121212] dark:accent-[#ffc61a]"
                  />
                  Hypothecation released on RC
                </label>
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171719] p-5">
            <h3 className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 mb-2">
              Loan terms
            </h3>
            <InfoList
              pairs={[
                ['Lending firm', firm.name],
                ['Vehicle price', inr(l.vehiclePrice)],
                ['Down payment', inr(l.downPayment)],
                ['Net financed', inr(view.terms.principal)],
                ['Processing fee', `${inr(view.terms.processingFee)} (${l.processingFeePct}%)`],
                ['Paid to dealer', inr(view.terms.netDisbursed)],
                ['Interest', `${METHOD_LABEL[l.method]} · ${l.rate}% per ${l.method === 'flat' ? 'month' : 'year'}`],
                ['Tenure', `${l.tenureMonths} months`],
                ['Total interest', inr(view.terms.totalInterest)],
                ['Total payable', inr(view.terms.totalPayable)],
                ['Monthly EMI', inr(view.terms.emi)],
                ['Sanction date', fmtDate(l.sanctionDate)],
                ['First EMI', fmtDate(l.firstEmiDate)],
              ]}
            />
          </section>

          <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171719] p-5">
            <h3 className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 mb-2">
              Rules
            </h3>
            <InfoList
              pairs={[
                ['Grace period', `${l.graceDays} days`],
                [
                  'Late fee',
                  l.lateFeeType === 'none'
                    ? 'None'
                    : l.lateFeeType === 'flat'
                      ? `${inr(l.lateFeeValue)} per late EMI`
                      : l.lateFeeType === 'perDay'
                        ? `${inr(l.lateFeeValue)} per day late`
                        : `${l.lateFeeValue}% of the EMI`,
                ],
                ['Bounce charge', inr(l.bounceCharge)],
                ['Seized on', l.seized ? fmtDate(l.seizedOn) : ''],
                ['Notes', l.notes],
              ]}
            />
          </section>
        </div>
      )}
    </div>
  );
}
