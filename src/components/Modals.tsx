import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type {
  ChargeKind,
  ConfirmState,
  Customer,
  EntryType,
  Firm,
  LedgerEntry,
  LoanView,
  PaymentMode,
} from '../types';
import { foreclosureText, nocText, receiptText } from '../lib/documents';
import {
  canDial,
  fmtDate,
  inr,
  parseDate,
  parseStrictAmount,
  PAYMENT_MODES,
  roundMoney,
  todayISO,
  waLink,
} from '../lib/format';
import { ErrorBanner, Field, SelectField } from './ui';

export function EntryModal({
  view,
  customer,
  initialType,
  existingReceiptNos,
  staffOptions = [],
  onSave,
  onClose,
}: {
  view: LoanView;
  customer: Customer;
  initialType: EntryType;
  existingReceiptNos: Set<string>;
  staffOptions?: string[];
  onSave: (entry: Omit<LedgerEntry, 'id' | 'createdAt'>) => void;
  onClose: () => void;
}) {
  const defaultAmount =
    initialType === 'payment'
      ? String(view.next ? Math.max(0, roundMoney(view.next.amount - view.next.paid)) : '')
      : initialType === 'charge'
        ? String(view.loan.bounceCharge || '')
        : '';

  const [amount, setAmount] = useState(defaultAmount);
  const [date, setDate] = useState(() => fmtDate(todayISO()));
  const [mode, setMode] = useState<PaymentMode>('Cash');
  const [receiptNo, setReceiptNo] = useState('');
  const [chargeKind, setChargeKind] = useState<ChargeKind>('bounce');
  const [collectedBy, setCollectedBy] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<string[]>([]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const title =
    initialType === 'payment'
      ? 'Record payment'
      : initialType === 'charge'
        ? 'Add charge'
        : 'Add waiver';

  const quickOptions: Array<[string, number]> =
    initialType === 'payment'
      ? [
          ['One EMI', view.next ? roundMoney(view.next.amount - view.next.paid) : 0],
          ['Overdue + charges', roundMoney(view.overdueAmount + view.chargesDue)],
          ['Overdue only', view.overdueAmount],
          ['Full balance', view.outstanding],
        ]
      : initialType === 'charge'
        ? [['Bounce charge', view.loan.bounceCharge]]
        : [['Charges due', view.chargesDue]];

  const uniqueQuick = quickOptions.filter(
    ([, a], i, arr) => a > 0 && arr.findIndex(([, b]) => b === a) === i,
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const today = todayISO();
    const parsedAmt = parseStrictAmount(amount);
    const parsedDate = parseDate(date);
    const manualRc = receiptNo.trim();
    const errs: string[] = [];

    if (parsedAmt === null || parsedAmt <= 0) {
      errs.push('Enter a valid positive amount.');
    }
    if (!parsedDate) {
      errs.push('Enter the date as DD/MM/YYYY.');
    } else if (parsedDate > today) {
      errs.push('The date cannot be in the future.');
    } else if (parsedDate < view.loan.sanctionDate) {
      errs.push(`The date cannot be before the sanction date (${fmtDate(view.loan.sanctionDate)}).`);
    }
    if (
      parsedAmt !== null &&
      parsedAmt > 0 &&
      initialType !== 'charge' &&
      parsedAmt > view.outstanding + 0.005
    ) {
      errs.push(`That is more than the remaining balance of ${inr(view.outstanding)}.`);
    }
    if (
      initialType === 'payment' &&
      manualRc &&
      existingReceiptNos.has(manualRc.toUpperCase())
    ) {
      errs.push(`Receipt number ${manualRc} is already used. Leave blank for automatic numbering.`);
    }

    if (errs.length) {
      setErrors(errs);
      return;
    }

    const rounded = Math.round(parsedAmt! * 100) / 100;
    onSave({
      loanId: view.loan.id,
      date: parsedDate!,
      type: initialType,
      amount: rounded,
      note: note.trim(),
      ...(initialType === 'payment'
        ? {
            mode,
            ...(manualRc ? { receiptNo: manualRc } : {}),
            ...(collectedBy.trim() ? { collectedBy: collectedBy.trim() } : {}),
          }
        : {}),
      ...(initialType === 'charge' ? { chargeKind } : {}),
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4 no-print"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="entry-modal-title"
        className="w-full max-w-lg max-h-[calc(100vh-2rem)] overflow-y-auto rounded-2xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#171719] p-6 shadow-xl"
      >
        <h2 id="entry-modal-title" className="text-lg font-bold tracking-tight">
          {title}
        </h2>
        <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1 mb-4">
          {customer.name} · {view.loan.loanNo} · Balance {inr(view.outstanding)}
        </p>

        <ErrorBanner errors={errors} />

        {uniqueQuick.length > 0 && (
          <div className="flex flex-wrap gap-2 my-4">
            {uniqueQuick.map(([label, val]) => (
              <button
                key={label}
                type="button"
                onClick={() => {
                  setAmount(String(val));
                  setErrors([]);
                }}
                className="px-3 py-1.5 min-h-[38px] text-xs font-semibold rounded-md border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer whitespace-nowrap tabular-nums"
              >
                {label} {inr(val)}
              </button>
            ))}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 mt-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Field
              label="Amount (₹)"
              value={amount}
              onChange={(v) => {
                setAmount(v);
                setErrors([]);
              }}
              inputMode="decimal"
            />
            <Field
              label={initialType === 'payment' ? 'Payment date' : 'Date'}
              value={date}
              onChange={(v) => {
                setDate(v);
                setErrors([]);
              }}
              placeholder="DD/MM/YYYY"
              hint="Past dates are allowed."
            />
            {initialType === 'payment' && (
              <>
                <SelectField
                  label="Payment mode"
                  value={mode}
                  onChange={(v) => setMode(v as PaymentMode)}
                  options={PAYMENT_MODES.map((m) => [m, m])}
                />
                <Field
                  label="Receipt no."
                  value={receiptNo}
                  onChange={(v) => {
                    setReceiptNo(v);
                    setErrors([]);
                  }}
                  placeholder="Automatic"
                />
                <div className="sm:col-span-2 space-y-2">
                  <Field
                    label="Collected by (agent / staff)"
                    value={collectedBy}
                    onChange={setCollectedBy}
                    placeholder="Optional staff name"
                  />
                  {staffOptions.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {staffOptions.map((name) => (
                        <button
                          key={name}
                          type="button"
                          onClick={() => setCollectedBy(name)}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md border cursor-pointer ${
                            collectedBy === name
                              ? 'border-[#121212] bg-[#121212] text-white dark:border-[#ffc61a] dark:bg-[#ffc61a] dark:text-[#121212]'
                              : 'border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                          }`}
                        >
                          {name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
            {initialType === 'charge' && (
              <SelectField
                label="Charge type"
                value={chargeKind}
                onChange={(v) => setChargeKind(v as ChargeKind)}
                options={[
                  ['bounce', 'Bounce charge'],
                  ['late', 'Late fee'],
                  ['other', 'Other'],
                ]}
                className="sm:col-span-2"
              />
            )}
            <Field
              label="Note"
              value={note}
              onChange={setNote}
              className="sm:col-span-2"
              placeholder="Optional reference or remark"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 min-h-[42px] rounded-lg border border-neutral-300 dark:border-neutral-700 text-sm font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 min-h-[42px] rounded-lg bg-[#121212] text-white dark:bg-[#ffc61a] dark:text-[#121212] text-sm font-semibold hover:opacity-90 cursor-pointer"
            >
              {initialType === 'payment'
                ? 'Save payment'
                : initialType === 'charge'
                  ? 'Save charge'
                  : 'Save waiver'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function triggerPrintDoc() {
  document.body.classList.add('printing-doc');
  window.print();
  window.setTimeout(() => document.body.classList.remove('printing-doc'), 400);
}

export function DocumentModal({
  kind,
  entry,
  view,
  customer,
  firm,
  balanceAfter,
  today,
  onCopy,
  onClose,
}: {
  kind: 'receipt' | 'noc';
  entry?: LedgerEntry;
  view: LoanView;
  customer: Customer;
  firm: Firm;
  balanceAfter?: number;
  today: string;
  onCopy: (text: string) => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const text =
    kind === 'receipt' && entry
      ? receiptText(entry, view, customer, firm, balanceAfter ?? view.outstanding)
      : nocText(view, customer, firm, today);

  const title =
    kind === 'receipt' && entry
      ? `Receipt ${entry.receiptNo ?? ''}`
      : 'NOC / loan closure letter';

  const v = view.loan.vehicle;
  const printSheet = (
    <div className="print-doc-portal hidden print:block p-8 font-sans text-[#111]">
      <div className="print-only-sheet max-w-2xl mx-auto">
        <div className="bg-[#ffc61a] border-2 border-[#111] rounded-lg px-5 py-4 mb-6">
          <h1 className="text-2xl font-bold m-0">{firm.name}</h1>
          {(firm.address || firm.phone) && (
            <p className="text-xs text-[#222] mt-1">
              {[firm.address, firm.phone].filter(Boolean).join(' · ')}
            </p>
          )}
        </div>
        {kind === 'receipt' && entry ? (
          <>
            <h2 className="text-sm font-semibold tracking-wider text-neutral-600 mb-3">
              PAYMENT RECEIPT
            </h2>
            <div className="text-3xl font-bold font-mono mb-5">{inr(entry.amount)}</div>
            <table className="w-full text-sm border-collapse">
              <tbody>
                {[
                  ['Receipt no.', entry.receiptNo ?? '-'],
                  ['Date', fmtDate(entry.date)],
                  ['Received from', `${customer.name}${customer.phone ? `, ${customer.phone}` : ''}`],
                  ['Loan', view.loan.loanNo],
                  ['Vehicle', `${v.makeModel} ${v.rcNumber}`.trim()],
                  ['Payment mode', entry.mode ?? 'Cash'],
                  ['Collected by', entry.collectedBy],
                  ['Note', entry.note],
                  ['Balance after this payment', inr(Math.max(0, balanceAfter ?? view.outstanding))],
                ]
                  .filter(([, val]) => val)
                  .map(([k, val]) => (
                    <tr key={k} className="border-b border-neutral-300">
                      <td className="py-2 text-neutral-600 w-2/5">{k}</td>
                      <td className="py-2 font-medium">{val}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
            <div className="mt-16 flex justify-between text-sm">
              <span>Customer signature</span>
              <span>For {firm.name}</span>
            </div>
          </>
        ) : (
          <>
            <h2 className="text-sm font-semibold tracking-wider text-neutral-600 mb-4">
              NO OBJECTION CERTIFICATE / LOAN CLOSURE LETTER
            </h2>
            <p className="text-sm mb-3">Date: {fmtDate(today)}</p>
            <p className="text-sm mb-3">To whomsoever it may concern,</p>
            <p className="text-sm leading-relaxed mb-4">
              This is to certify that <strong>{customer.name}</strong>, resident of{' '}
              {customer.address || '-'}, had taken a vehicle loan (Loan no.{' '}
              <strong>{view.loan.loanNo}</strong>) of <strong>{inr(view.terms.principal)}</strong>{' '}
              from {firm.name}, sanctioned on {fmtDate(view.loan.sanctionDate)}, against the vehicle
              below.
            </p>
            <table className="w-full text-sm border-collapse mb-4">
              <tbody>
                {[
                  ['Make / model', v.makeModel || '-'],
                  ['Registration (RC) no.', v.rcNumber || '-'],
                  ['Chassis no.', v.chassisNumber || '-'],
                  ['Engine no.', v.engineNumber || '-'],
                  ['Total repaid', inr(view.paidTotal)],
                  ['Closed on', fmtDate(view.closedOn)],
                ].map(([k, val]) => (
                  <tr key={k} className="border-b border-neutral-300">
                    <td className="py-2 text-neutral-600 w-2/5">{k}</td>
                    <td className="py-2 font-medium">{val}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-sm leading-relaxed">
              The loan has been repaid in full and closed. No dues remain against this loan.{' '}
              {firm.name} has no objection to the removal of its hypothecation from the registration
              certificate of the above vehicle.
            </p>
            <div className="mt-16 flex justify-end text-sm">
              <div className="text-right">
                <p>For {firm.name}</p>
                <p className="mt-10 font-medium">Authorised signatory</p>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );

  return (
    <>
      {createPortal(printSheet, document.body)}
      <div
        className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4 no-print"
        onClick={(e) => e.target === e.currentTarget && onClose()}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="doc-modal-title"
          className="w-full max-w-xl max-h-[calc(100vh-2rem)] overflow-y-auto rounded-2xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#171719] p-6 shadow-xl"
        >
          <h2 id="doc-modal-title" className="text-lg font-bold tracking-tight mb-4">
            {title}
          </h2>

          {kind === 'receipt' && entry && (
            <div className="bg-[#ffc61a] text-[#121212] border border-[#121212] rounded-xl px-4 py-3 mb-4">
              <span className="text-xs font-semibold block">Received</span>
              <strong className="text-3xl font-bold font-mono tabular-nums">{inr(entry.amount)}</strong>
              <span className="block text-xs text-[#3b3000] mt-0.5">
                {fmtDate(entry.date)} · {entry.mode ?? 'Cash'}
              </span>
            </div>
          )}

          <pre className="whitespace-pre-wrap break-words rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#111113] p-4 text-xs leading-relaxed font-mono max-h-[42vh] overflow-y-auto">
            {text}
          </pre>

          <div className="flex flex-wrap items-center justify-end gap-2 mt-5">
            <button
              type="button"
              onClick={triggerPrintDoc}
              className="px-4 py-2 min-h-[42px] rounded-lg border border-neutral-300 dark:border-neutral-700 text-sm font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
            >
              Print
            </button>
            {canDial(customer.phone) && (
              <a
                href={waLink(customer.phone, text)}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 min-h-[42px] inline-flex items-center rounded-lg border border-neutral-300 dark:border-neutral-700 text-sm font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                Send on WhatsApp
              </a>
            )}
            <button
              type="button"
              onClick={() => onCopy(text)}
              className="px-4 py-2 min-h-[42px] rounded-lg border border-neutral-300 dark:border-neutral-700 text-sm font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
            >
              Copy
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 min-h-[42px] rounded-lg bg-[#121212] text-white dark:bg-[#ffc61a] dark:text-[#121212] text-sm font-semibold hover:opacity-90 cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

export function MessageModal({
  title,
  text,
  onClose,
}: {
  title: string;
  text: string;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4 no-print"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="msg-modal-title"
        className="w-full max-w-lg max-h-[calc(100vh-2rem)] overflow-y-auto rounded-2xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#171719] p-6 shadow-xl"
      >
        <h2 id="msg-modal-title" className="text-lg font-bold tracking-tight mb-3">
          {title}
        </h2>
        <pre className="whitespace-pre-wrap break-words rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#111113] p-4 text-xs leading-relaxed font-mono max-h-[45vh] overflow-y-auto">
          {text}
        </pre>
        <div className="flex justify-end mt-5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 min-h-[42px] rounded-lg bg-[#121212] text-white dark:bg-[#ffc61a] dark:text-[#121212] text-sm font-semibold hover:opacity-90 cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

export function ForeclosureModal({
  view,
  customer,
  firm,
  today,
  staffOptions = [],
  onCopy,
  onCloseLoan,
  onClose,
}: {
  view: LoanView;
  customer: Customer;
  firm: Firm;
  today: string;
  staffOptions?: string[];
  onCopy: (text: string) => void;
  onCloseLoan: (payload: {
    paidAmount: number;
    rebate: number;
    mode: PaymentMode;
    collectedBy?: string;
    note: string;
  }) => void;
  onClose: () => void;
}) {
  const [rebateStr, setRebateStr] = useState('0');
  const [mode, setMode] = useState<PaymentMode>('UPI');
  const [collectedBy, setCollectedBy] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const parsedRebate = parseStrictAmount(rebateStr);
  const rebate = parsedRebate !== null ? Math.min(view.outstanding, Math.round(parsedRebate * 100) / 100) : 0;
  const netPayable = Math.max(0, roundMoney(view.outstanding - rebate));

  const text = foreclosureText(view, customer, firm, today, {
    principalOutstanding: view.principalOutstanding,
    interestReceivable: view.interestReceivable,
    chargesDue: view.chargesDue,
    rebate,
    netPayable,
    validDays: 7,
  });

  const handleCloseLoan = () => {
    if (parsedRebate === null) {
      setError('Enter a valid non-negative rebate amount.');
      return;
    }
    onCloseLoan({
      paidAmount: netPayable,
      rebate,
      mode,
      ...(collectedBy.trim() ? { collectedBy: collectedBy.trim() } : {}),
      note: rebate > 0 ? `Foreclosure closure (rebate ${inr(rebate)})` : 'Foreclosure closure',
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4 no-print"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="foreclose-modal-title"
        className="w-full max-w-xl max-h-[calc(100vh-2rem)] overflow-y-auto rounded-2xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#171719] p-6 shadow-xl space-y-4"
      >
        <div>
          <h2 id="foreclose-modal-title" className="text-lg font-bold tracking-tight">
            Foreclosure quote
          </h2>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-0.5">
            {customer.name} · {view.loan.loanNo} · Valid 7 days
          </p>
        </div>

        <div className="bg-[#ffc61a] text-[#121212] border border-[#121212] rounded-xl px-4 py-3.5">
          <span className="text-xs font-semibold block">Net foreclosure amount</span>
          <strong className="text-3xl font-bold font-mono tabular-nums">{inr(netPayable)}</strong>
          <span className="block text-xs text-[#3b3000] mt-0.5">
            Principal {inr(view.principalOutstanding)} · Interest {inr(view.interestReceivable)} · Charges {inr(view.chargesDue)}
          </span>
        </div>

        <ErrorBanner errors={error ? [error] : []} />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <Field
            label="Early closure rebate / discount (₹)"
            value={rebateStr}
            onChange={(v) => {
              setRebateStr(v);
              setError('');
            }}
            inputMode="decimal"
            hint="Optional waiver on remaining interest or charges"
          />
          <SelectField
            label="Payment mode"
            value={mode}
            onChange={(v) => setMode(v as PaymentMode)}
            options={PAYMENT_MODES.map((m) => [m, m])}
          />
          <div className="sm:col-span-2 space-y-1.5">
            <Field
              label="Collected by (agent / staff)"
              value={collectedBy}
              onChange={setCollectedBy}
              placeholder="Optional staff name"
            />
            {staffOptions.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {staffOptions.map((name) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => setCollectedBy(name)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md border cursor-pointer ${
                      collectedBy === name
                        ? 'border-[#121212] bg-[#121212] text-white dark:border-[#ffc61a] dark:bg-[#ffc61a] dark:text-[#121212]'
                        : 'border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                    }`}
                  >
                    {name}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <pre className="whitespace-pre-wrap break-words rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#111113] p-3.5 text-xs leading-relaxed font-mono max-h-[28vh] overflow-y-auto">
          {text}
        </pre>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          {canDial(customer.phone) && (
            <a
              href={waLink(customer.phone, text)}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-2 min-h-[40px] inline-flex items-center rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              WhatsApp quote
            </a>
          )}
          <button
            type="button"
            onClick={() => onCopy(text)}
            className="px-3.5 py-2 min-h-[40px] rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
          >
            Copy quote
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 min-h-[40px] rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleCloseLoan}
            className="px-4 py-2 min-h-[40px] rounded-lg bg-[#121212] text-white dark:bg-[#ffc61a] dark:text-[#121212] text-xs font-semibold hover:opacity-90 cursor-pointer"
          >
            Close loan at {inr(netPayable)}
          </button>
        </div>
      </div>
    </div>
  );
}

/** In-app confirmation modal replacing native confirm(), which is blocked in sandboxed iframes. */
export function ConfirmModal({
  state,
  onClose,
}: {
  state: ConfirmState;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4 no-print"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-modal-title"
        className="w-full max-w-md rounded-2xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#171719] p-6 shadow-xl"
      >
        <h2 id="confirm-modal-title" className="text-lg font-bold tracking-tight">
          {state.title}
        </h2>
        <p className="text-sm text-neutral-600 dark:text-neutral-300 mt-2 whitespace-pre-line leading-relaxed">
          {state.message}
        </p>
        <div className="flex items-center justify-end gap-2.5 mt-6">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 min-h-[42px] rounded-lg border border-neutral-300 dark:border-neutral-700 text-sm font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              state.onConfirm();
              onClose();
            }}
            className={`px-4 py-2 min-h-[42px] rounded-lg text-sm font-semibold cursor-pointer ${
              state.danger
                ? 'bg-[#b3261e] text-white hover:bg-[#961f18]'
                : 'bg-[#121212] text-white dark:bg-[#ffc61a] dark:text-[#121212] hover:opacity-90'
            }`}
          >
            {state.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
