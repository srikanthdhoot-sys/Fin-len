import { useEffect, useState } from 'react';
import type { Customer, Firm, LoanView } from '../types';
import { compareLedgerLines } from '../lib/finance';
import { fmtDate, inr, phoneDigits, roundMoney } from '../lib/format';
import { ErrorBanner, Field, KpiTile, RcPlate, SelectField, StatusText, TableWrap, TextAreaField } from './ui';

export function CustomerDetail({
  customer,
  loans,
  firms,
  onBack,
  onOpenLoan,
  onSaveProfile,
}: {
  customer: Customer;
  loans: LoanView[];
  firms: Firm[];
  onBack: () => void;
  onOpenLoan: (loanId: string) => void;
  onSaveProfile: (updated: Partial<Customer>) => void;
}) {
  const [profile, setProfile] = useState({
    name: customer.name,
    phone: customer.phone,
    idType: customer.idType,
    idLast4: customer.idLast4,
    address: customer.address,
    guarantorName: customer.guarantorName,
    guarantorPhone: customer.guarantorPhone,
    guarantorAddress: customer.guarantorAddress,
    documentNotes: customer.documentNotes,
  });
  const [errors, setErrors] = useState<string[]>([]);

  useEffect(() => {
    setProfile({
      name: customer.name,
      phone: customer.phone,
      idType: customer.idType,
      idLast4: customer.idLast4,
      address: customer.address,
      guarantorName: customer.guarantorName,
      guarantorPhone: customer.guarantorPhone,
      guarantorAddress: customer.guarantorAddress,
      documentNotes: customer.documentNotes,
    });
    setErrors([]);
  }, [customer]);

  const firmName = (id: string) => firms.find((f) => f.id === id)?.name ?? firms[0]?.name ?? 'Firm';

  const lines = loans
    .flatMap((v) => v.ledger.map((row) => ({ ...row, loanNo: v.loan.loanNo })))
    .sort(compareLedgerLines);

  let running = 0;
  const combined = lines.map((row) => {
    running = roundMoney(running + row.debit - row.credit);
    return { ...row, runningBalance: Math.max(0, running) };
  });

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: string[] = [];
    if (!profile.name.trim()) errs.push("Enter the customer's name.");
    if (phoneDigits(profile.phone).length !== 10) errs.push('Enter a 10-digit phone number.');
    if (errs.length) {
      setErrors(errs);
      return;
    }
    setErrors([]);
    onSaveProfile({
      ...profile,
      name: profile.name.trim(),
      phone: phoneDigits(profile.phone),
      guarantorPhone: phoneDigits(profile.guarantorPhone),
      idLast4: profile.idLast4.trim().slice(-4).toUpperCase(),
    });
  };

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="text-sm font-medium text-neutral-500 dark:text-neutral-400 hover:text-[#121212] dark:hover:text-white min-h-[40px] cursor-pointer"
      >
        ← Back
      </button>

      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">{customer.name}</h1>
        <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
          Customer ledger · {loans.length} loan{loans.length === 1 ? '' : 's'}
        </p>
      </div>

      <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <KpiTile
          label="Outstanding"
          value={inr(loans.reduce((s, v) => s + v.outstanding, 0))}
          tone="hero"
        />
        <KpiTile
          label="Overdue"
          value={inr(loans.reduce((s, v) => s + v.overdueAmount, 0))}
          tone={loans.some((v) => v.overdueAmount > 0) ? 'danger' : 'default'}
        />
        <KpiTile
          label="Received so far"
          value={inr(loans.reduce((s, v) => s + v.paidTotal, 0))}
        />
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold">Loans</h2>
        <TableWrap>
          <table className="w-full text-sm border-collapse min-w-[540px]">
            <thead>
              <tr className="border-b border-neutral-200 dark:border-neutral-800 text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                <th className="py-3 px-4 text-left">Loan</th>
                <th className="py-3 px-4 text-left">Vehicle</th>
                <th className="py-3 px-4 text-left">Firm</th>
                <th className="py-3 px-4 text-right">Outstanding</th>
                <th className="py-3 px-4 text-right">Overdue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {loans.map((v) => (
                <tr
                  key={v.loan.id}
                  onClick={() => onOpenLoan(v.loan.id)}
                  className="cursor-pointer hover:bg-neutral-50 dark:hover:bg-neutral-900/60"
                >
                  <td className="py-3 px-4">
                    <div className="font-mono font-semibold">{v.loan.loanNo}</div>
                    <StatusText status={v.status} sample={v.loan.sample} />
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <RcPlate value={v.loan.vehicle.rcNumber} />
                      <span className="text-neutral-600 dark:text-neutral-300">
                        {v.loan.vehicle.makeModel}
                      </span>
                    </div>
                  </td>
                  <td className="py-3 px-4">{firmName(v.loan.firmId)}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{inr(v.outstanding)}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    {v.overdueAmount > 0 ? (
                      <span className="text-[#b3261e] dark:text-[#ff8a7a] font-semibold">
                        {inr(v.overdueAmount)}
                      </span>
                    ) : (
                      '-'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold">Combined ledger</h2>
        <TableWrap>
          <table className="w-full text-sm border-collapse min-w-[640px]">
            <thead>
              <tr className="border-b border-neutral-200 dark:border-neutral-800 text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                <th className="py-3 px-4 text-left">Date</th>
                <th className="py-3 px-4 text-left">Loan</th>
                <th className="py-3 px-4 text-left">Particulars</th>
                <th className="py-3 px-4 text-right">Debit</th>
                <th className="py-3 px-4 text-right">Credit</th>
                <th className="py-3 px-4 text-right">Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {combined.map((row) => (
                <tr key={`${row.loanNo}-${row.id}`}>
                  <td className="py-2.5 px-4 font-mono tabular-nums whitespace-nowrap">
                    {fmtDate(row.date)}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-xs whitespace-nowrap">{row.loanNo}</td>
                  <td className="py-2.5 px-4">
                    <div className="font-semibold">{row.label}</div>
                    {row.detail && (
                      <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                        {row.detail}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                    {row.debit > 0 ? inr(row.debit) : '-'}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                    {row.credit > 0 ? (
                      <span className="text-[#0b6b3a] dark:text-[#5fd08f] font-semibold">
                        {inr(row.credit)}
                      </span>
                    ) : (
                      '-'
                    )}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono font-semibold tabular-nums">
                    {inr(row.runningBalance)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </section>

      <form
        onSubmit={handleSave}
        className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171719] p-5 sm:p-6 space-y-4"
      >
        <h2 className="text-base font-bold">Profile</h2>
        <ErrorBanner errors={errors} />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <Field
            label="Name"
            value={profile.name}
            onChange={(v) => setProfile((p) => ({ ...p, name: v }))}
          />
          <Field
            label="Phone"
            value={profile.phone}
            onChange={(v) => setProfile((p) => ({ ...p, phone: v }))}
            inputMode="tel"
          />
          <SelectField
            label="ID type"
            value={profile.idType}
            onChange={(v) => setProfile((p) => ({ ...p, idType: v as 'Aadhaar' | 'PAN' }))}
            options={[
              ['Aadhaar', 'Aadhaar'],
              ['PAN', 'PAN'],
            ]}
          />
          <Field
            label="ID last 4 characters"
            value={profile.idLast4}
            onChange={(v) => setProfile((p) => ({ ...p, idLast4: v }))}
            maxLength={4}
          />
          <TextAreaField
            label="Address"
            value={profile.address}
            onChange={(v) => setProfile((p) => ({ ...p, address: v }))}
            className="sm:col-span-2"
          />
          <Field
            label="Guarantor name"
            value={profile.guarantorName}
            onChange={(v) => setProfile((p) => ({ ...p, guarantorName: v }))}
          />
          <Field
            label="Guarantor phone"
            value={profile.guarantorPhone}
            onChange={(v) => setProfile((p) => ({ ...p, guarantorPhone: v }))}
            inputMode="tel"
          />
          <TextAreaField
            label="Guarantor address"
            value={profile.guarantorAddress}
            onChange={(v) => setProfile((p) => ({ ...p, guarantorAddress: v }))}
            className="sm:col-span-2"
          />
          <TextAreaField
            label="Photo / document notes"
            value={profile.documentNotes}
            onChange={(v) => setProfile((p) => ({ ...p, documentNotes: v }))}
            className="sm:col-span-2"
          />
        </div>
        <div className="pt-1">
          <button
            type="submit"
            className="px-4 py-2 min-h-[42px] rounded-lg bg-[#121212] text-white dark:bg-[#ffc61a] dark:text-[#121212] text-sm font-semibold hover:opacity-90 cursor-pointer"
          >
            Save profile
          </button>
        </div>
      </form>
    </div>
  );
}
