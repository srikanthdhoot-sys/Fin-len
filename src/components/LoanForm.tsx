import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  Firm,
  HypothecationStatus,
  InterestMethod,
  LateFeeType,
  LedgerEntry,
  Loan,
  LoanFormState,
  PaymentMode,
} from '../types';
import { buildSchedule, computeTerms, MAX_TENURE_MONTHS } from '../lib/finance';
import {
  addMonths,
  fmtDate,
  inr,
  METHOD_LABEL,
  parseAmount,
  parseDate,
  parseStrictAmount,
  PAYMENT_MODES,
  phoneDigits,
  todayISO,
} from '../lib/format';
import { DRAFT_KEY } from '../lib/storage';
import { ErrorBanner, Field, InfoList, SelectField, TextAreaField } from './ui';

export function makeBlankForm(defaultFirmId: string, today: string): LoanFormState {
  return {
    editId: '',
    firmId: defaultFirmId,
    name: '',
    phone: '',
    idType: 'Aadhaar',
    idLast4: '',
    address: '',
    guarantorName: '',
    guarantorPhone: '',
    guarantorAddress: '',
    documentNotes: '',
    makeModel: '',
    rcNumber: '',
    chassisNumber: '',
    engineNumber: '',
    dealerName: '',
    hypothecation: 'pending',
    insuranceExpiry: '',
    permitExpiry: '',
    fitnessExpiry: '',
    form35Issued: false,
    form35Date: '',
    rcReceived: false,
    nokVerified: false,
    vehiclePrice: '',
    downPayment: '',
    processingFeePct: '2',
    rate: '18',
    tenureMonths: '24',
    method: 'simple',
    sanctionDate: fmtDate(today),
    firstEmiDate: fmtDate(addMonths(today, 1)),
    graceDays: '3',
    lateFeeType: 'flat',
    lateFeeValue: '100',
    bounceCharge: '300',
    notes: '',
    markPaid: true,
    paidCount: '',
    paidMode: 'Cash',
    perEmi: false,
    emiDates: {},
    emiModes: {},
  };
}

export function LoanForm({
  firms,
  initial,
  isEdit,
  onSave,
  onBack,
  onNotify,
}: {
  firms: Firm[];
  initial: LoanFormState;
  isEdit: boolean;
  onSave: (payload: {
    editId?: string;
    customer: {
      name: string;
      phone: string;
      idType: 'Aadhaar' | 'PAN';
      idLast4: string;
      address: string;
      guarantorName: string;
      guarantorPhone: string;
      guarantorAddress: string;
      documentNotes: string;
    };
    loan: Omit<Loan, 'id' | 'loanNo' | 'customerId' | 'createdAt' | 'seized'>;
    paidEntries: Array<Omit<LedgerEntry, 'id' | 'createdAt' | 'loanId'>>;
  }) => void;
  onBack: () => void;
  onNotify: (msg: string) => void;
}) {
  const [form, setForm] = useState<LoanFormState>(initial);
  const [errors, setErrors] = useState<string[]>([]);
  const errRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setForm(initial);
    setErrors([]);
  }, [initial]);

  useEffect(() => {
    if (isEdit) return;
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(form));
    } catch {
      // ignore storage quota errors for draft
    }
  }, [form, isEdit]);

  const set = <K extends keyof LoanFormState>(key: K, value: LoanFormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const today = todayISO();
  const termsInput = useMemo(
    () => ({
      vehiclePrice: parseAmount(form.vehiclePrice),
      downPayment: parseAmount(form.downPayment),
      processingFeePct: parseAmount(form.processingFeePct),
      rate: parseAmount(form.rate),
      tenureMonths: Math.min(MAX_TENURE_MONTHS, Math.round(parseAmount(form.tenureMonths))),
      method: form.method,
    }),
    [form.vehiclePrice, form.downPayment, form.processingFeePct, form.rate, form.tenureMonths, form.method],
  );

  const preview = useMemo(() => computeTerms(termsInput), [termsInput]);

  const pastEmis = useMemo(() => {
    if (isEdit) return [];
    const first = parseDate(form.firstEmiDate);
    if (!first || termsInput.vehiclePrice <= 0 || termsInput.tenureMonths < 1) return [];
    return buildSchedule(termsInput, first).filter((s) => s.dueDate <= today);
  }, [isEdit, form.firstEmiDate, termsInput, today]);

  const paidCount = useMemo(() => {
    if (!form.markPaid || !pastEmis.length) return 0;
    const raw = form.paidCount.trim();
    const n = raw === '' ? pastEmis.length : Math.round(parseAmount(raw));
    return Math.max(0, Math.min(pastEmis.length, n));
  }, [form.markPaid, form.paidCount, pastEmis.length]);

  const switchMethod = (method: InterestMethod) => {
    if (method === form.method) return;
    const rate = parseAmount(form.rate);
    let nextRate = form.rate;
    if (rate > 0 && (method === 'flat') !== (form.method === 'flat')) {
      nextRate = String(Math.round((method === 'flat' ? rate / 12 : rate * 12) * 100) / 100);
    }
    setForm((prev) => ({ ...prev, method, rate: nextRate }));
  };

  const resetDraft = () => {
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {
      // ignore
    }
    setForm(makeBlankForm(firms[0]?.id ?? 'f1', todayISO()));
    setErrors([]);
    onNotify('Form cleared');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const nowToday = todayISO();
    const errs: string[] = [];

    const price = parseStrictAmount(form.vehiclePrice);
    const down = parseStrictAmount(form.downPayment);
    const procPct = parseStrictAmount(form.processingFeePct);
    const rate = parseStrictAmount(form.rate);
    const tenureRaw = parseStrictAmount(form.tenureMonths);
    const graceRaw = parseStrictAmount(form.graceDays);
    const lateVal = parseStrictAmount(form.lateFeeValue);
    const bounce = parseStrictAmount(form.bounceCharge);
    const sanction = parseDate(form.sanctionDate);
    const first = parseDate(form.firstEmiDate);
    const insExp = form.insuranceExpiry.trim() ? parseDate(form.insuranceExpiry) : '';
    const perExp = form.permitExpiry.trim() ? parseDate(form.permitExpiry) : '';
    const fitExp = form.fitnessExpiry.trim() ? parseDate(form.fitnessExpiry) : '';
    const f35Date = form.form35Date.trim() ? parseDate(form.form35Date) : '';
    if (form.insuranceExpiry.trim() && !insExp) errs.push('Enter insurance expiry as DD/MM/YYYY.');
    if (form.permitExpiry.trim() && !perExp) errs.push('Enter permit expiry as DD/MM/YYYY.');
    if (form.fitnessExpiry.trim() && !fitExp) errs.push('Enter fitness expiry as DD/MM/YYYY.');
    if (form.form35Date.trim() && !f35Date) errs.push('Enter Form 35 date as DD/MM/YYYY.');

    if (!form.name.trim()) errs.push("Enter the customer's name.");
    if (phoneDigits(form.phone).length !== 10) errs.push('Enter a 10-digit phone number.');
    if (price === null || price <= 0) errs.push('Enter a valid positive vehicle price.');
    if (down === null) errs.push('Down payment cannot be negative or invalid.');
    else if (price !== null && price > 0 && down >= price) {
      errs.push('The down payment must be less than the vehicle price.');
    }
    if (procPct === null) errs.push('Processing fee must be a valid non-negative number.');
    if (rate === null) errs.push('Interest rate must be a valid non-negative number.');
    if (tenureRaw === null || Math.round(tenureRaw) < 1 || Math.round(tenureRaw) > MAX_TENURE_MONTHS) {
      errs.push(`Enter a tenure between 1 and ${MAX_TENURE_MONTHS} months.`);
    }
    if (graceRaw === null) errs.push('Grace period must be a valid non-negative number.');
    if (lateVal === null) errs.push('Late fee value must be a valid non-negative number.');
    if (bounce === null) errs.push('Bounce charge must be a valid non-negative number.');

    if (!sanction) errs.push('Enter the sanction date as DD/MM/YYYY.');
    else if (sanction > nowToday) errs.push('The sanction date cannot be in the future.');
    if (!first) errs.push('Enter the first EMI date as DD/MM/YYYY.');
    else if (sanction && first < sanction) {
      errs.push('The first EMI date cannot be before the sanction date.');
    }

    const paidEntries: Array<Omit<LedgerEntry, 'id' | 'createdAt' | 'loanId'>> = [];
    if (!isEdit && form.markPaid && pastEmis.length > 0) {
      const sliced = pastEmis.slice(0, paidCount);
      for (const inst of sliced) {
        const chosenDate = form.perEmi
          ? parseDate(form.emiDates[String(inst.no)] ?? fmtDate(inst.dueDate))
          : inst.dueDate;
        if (!chosenDate || chosenDate > nowToday || (sanction && chosenDate < sanction)) {
          errs.push(`Payment date for EMI ${inst.no} must be between the sanction date and today.`);
          break;
        }
        paidEntries.push({
          date: chosenDate,
          type: 'payment',
          amount: inst.amount,
          mode: form.perEmi ? (form.emiModes[String(inst.no)] ?? form.paidMode) : form.paidMode,
          note: `EMI ${inst.no}`,
        });
      }
    }

    if (errs.length) {
      setErrors(errs);
      errRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    const finalTerms = {
      vehiclePrice: price!,
      downPayment: down!,
      processingFeePct: procPct!,
      rate: rate!,
      tenureMonths: Math.round(tenureRaw!),
      method: form.method,
    };

    onSave({
      ...(isEdit ? { editId: form.editId } : {}),
      customer: {
        name: form.name.trim(),
        phone: phoneDigits(form.phone),
        idType: form.idType,
        idLast4: form.idLast4.trim().slice(-4).toUpperCase(),
        address: form.address.trim(),
        guarantorName: form.guarantorName.trim(),
        guarantorPhone: phoneDigits(form.guarantorPhone),
        guarantorAddress: form.guarantorAddress.trim(),
        documentNotes: form.documentNotes.trim(),
      },
      loan: {
        ...finalTerms,
        firmId: form.firmId,
        vehicle: {
          makeModel: form.makeModel.trim(),
          rcNumber: form.rcNumber.trim().toUpperCase(),
          chassisNumber: form.chassisNumber.trim().toUpperCase(),
          engineNumber: form.engineNumber.trim().toUpperCase(),
          dealerName: form.dealerName.trim(),
          hypothecation: form.hypothecation,
          ...(insExp ? { insuranceExpiry: insExp } : {}),
          ...(perExp ? { permitExpiry: perExp } : {}),
          ...(fitExp ? { fitnessExpiry: fitExp } : {}),
          ...(form.form35Issued ? { form35Issued: true } : {}),
          ...(f35Date ? { form35Date: f35Date } : {}),
          ...(form.rcReceived ? { rcReceived: true } : {}),
          ...(form.nokVerified ? { nokVerified: true } : {}),
        },
        sanctionDate: sanction!,
        firstEmiDate: first!,
        graceDays: Math.round(graceRaw!),
        lateFeeType: form.lateFeeType,
        lateFeeValue: lateVal!,
        bounceCharge: bounce!,
        notes: form.notes.trim(),
      },
      paidEntries,
    });
  };

  const unit = form.method === 'flat' ? 'month' : 'year';
  const modeOpts: Array<[string, string]> = PAYMENT_MODES.map((m) => [m, m]);

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <button
        type="button"
        onClick={onBack}
        className="text-sm font-medium text-neutral-500 dark:text-neutral-400 hover:text-[#121212] dark:hover:text-white min-h-[40px] cursor-pointer"
      >
        ← Back
      </button>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{isEdit ? 'Edit loan' : 'New loan'}</h1>
          {!isEdit && (
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
              Automatically saved as a draft in this browser while you type.
            </p>
          )}
        </div>
        {!isEdit && (
          <button
            type="button"
            onClick={resetDraft}
            className="px-3.5 py-2 min-h-[40px] rounded-lg border border-neutral-300 dark:border-neutral-700 text-sm font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
          >
            Start afresh
          </button>
        )}
      </div>

      <div ref={errRef}>
        <ErrorBanner errors={errors} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-6 items-start">
        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171719] p-5 sm:p-6 space-y-7">
          <section>
            <h2 className="text-base font-bold mb-3">Lending firm</h2>
            <div className="inline-flex flex-wrap gap-1 p-1 rounded-lg bg-neutral-200/70 dark:bg-neutral-800/80">
              {firms.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => set('firmId', f.id)}
                  aria-pressed={form.firmId === f.id}
                  className={`px-3.5 py-2 min-h-[38px] text-sm font-medium rounded-md whitespace-nowrap cursor-pointer transition-colors ${
                    form.firmId === f.id
                      ? 'bg-white dark:bg-neutral-950 text-[#121212] dark:text-white shadow-xs'
                      : 'text-neutral-600 dark:text-neutral-300'
                  }`}
                >
                  {f.name}
                </button>
              ))}
            </div>
          </section>

          <section>
            <h2 className="text-base font-bold mb-3">Customer</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <Field label="Customer name" value={form.name} onChange={(v) => set('name', v)} />
              <Field label="Phone" value={form.phone} onChange={(v) => set('phone', v)} inputMode="tel" placeholder="10-digit mobile" />
              <SelectField
                label="ID type"
                value={form.idType}
                onChange={(v) => set('idType', v as 'Aadhaar' | 'PAN')}
                options={[
                  ['Aadhaar', 'Aadhaar'],
                  ['PAN', 'PAN'],
                ]}
              />
              <Field
                label="ID last 4 characters"
                value={form.idLast4}
                onChange={(v) => set('idLast4', v)}
                maxLength={4}
                hint="Only the last four are stored."
              />
              <TextAreaField label="Address" value={form.address} onChange={(v) => set('address', v)} className="sm:col-span-2" />
              <Field label="Guarantor name" value={form.guarantorName} onChange={(v) => set('guarantorName', v)} />
              <Field label="Guarantor phone" value={form.guarantorPhone} onChange={(v) => set('guarantorPhone', v)} inputMode="tel" />
              <TextAreaField label="Guarantor address" value={form.guarantorAddress} onChange={(v) => set('guarantorAddress', v)} className="sm:col-span-2" />
              <TextAreaField label="Photo / document notes" value={form.documentNotes} onChange={(v) => set('documentNotes', v)} className="sm:col-span-2" />
            </div>
          </section>

          <section>
            <h2 className="text-base font-bold mb-3">Vehicle</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <Field label="Make / model" value={form.makeModel} onChange={(v) => set('makeModel', v)} placeholder="Bajaj RE Compact" />
              <Field label="RTO / RC number" value={form.rcNumber} onChange={(v) => set('rcNumber', v)} placeholder="MH 12 AB 1234" />
              <Field label="Chassis number" value={form.chassisNumber} onChange={(v) => set('chassisNumber', v)} />
              <Field label="Engine number" value={form.engineNumber} onChange={(v) => set('engineNumber', v)} />
              <Field label="Showroom / dealer" value={form.dealerName} onChange={(v) => set('dealerName', v)} />
              <SelectField
                label="Hypothecation"
                value={form.hypothecation}
                onChange={(v) => set('hypothecation', v as HypothecationStatus)}
                options={[
                  ['pending', 'Pending'],
                  ['marked', 'Marked on RC'],
                  ['released', 'Released'],
                ]}
              />
              <Field
                label="Insurance expiry"
                value={form.insuranceExpiry}
                onChange={(v) => set('insuranceExpiry', v)}
                placeholder="DD/MM/YYYY"
              />
              <Field
                label="Permit expiry"
                value={form.permitExpiry}
                onChange={(v) => set('permitExpiry', v)}
                placeholder="DD/MM/YYYY"
              />
              <Field
                label="Fitness expiry"
                value={form.fitnessExpiry}
                onChange={(v) => set('fitnessExpiry', v)}
                placeholder="DD/MM/YYYY"
              />
              <Field
                label="Form 35 issued date"
                value={form.form35Date}
                onChange={(v) => set('form35Date', v)}
                placeholder="DD/MM/YYYY"
              />
              <div className="sm:col-span-2 flex flex-wrap gap-5 pt-1">
                <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.form35Issued}
                    onChange={(e) => set('form35Issued', e.target.checked)}
                    className="w-4 h-4 accent-[#121212] dark:accent-[#ffc61a]"
                  />
                  Form 35 issued
                </label>
                <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.rcReceived}
                    onChange={(e) => set('rcReceived', e.target.checked)}
                    className="w-4 h-4 accent-[#121212] dark:accent-[#ffc61a]"
                  />
                  Original RC received
                </label>
                <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.nokVerified}
                    onChange={(e) => set('nokVerified', e.target.checked)}
                    className="w-4 h-4 accent-[#121212] dark:accent-[#ffc61a]"
                  />
                  NOC / HP release verified
                </label>
              </div>
            </div>
          </section>

          <section>
            <h2 className="text-base font-bold mb-3">Loan terms</h2>
            <div className="inline-flex flex-wrap gap-1 p-1 rounded-lg bg-neutral-200/70 dark:bg-neutral-800/80 mb-4">
              {(['simple', 'flat', 'reducing'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => switchMethod(m)}
                  aria-pressed={form.method === m}
                  className={`px-3.5 py-2 min-h-[38px] text-sm font-medium rounded-md whitespace-nowrap cursor-pointer transition-colors ${
                    form.method === m
                      ? 'bg-white dark:bg-neutral-950 text-[#121212] dark:text-white shadow-xs'
                      : 'text-neutral-600 dark:text-neutral-300'
                  }`}
                >
                  {METHOD_LABEL[m]}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <Field label="Vehicle price (₹)" value={form.vehiclePrice} onChange={(v) => set('vehiclePrice', v)} inputMode="decimal" />
              <Field label="Down payment (₹)" value={form.downPayment} onChange={(v) => set('downPayment', v)} inputMode="decimal" />
              <Field label="Processing fee (%)" value={form.processingFeePct} onChange={(v) => set('processingFeePct', v)} inputMode="decimal" />
              <Field label={`Interest rate (% per ${unit})`} value={form.rate} onChange={(v) => set('rate', v)} inputMode="decimal" />
              <Field label="Tenure (months)" value={form.tenureMonths} onChange={(v) => set('tenureMonths', v)} inputMode="numeric" hint={`Max ${MAX_TENURE_MONTHS} months`} />
              <Field label="Sanction / disbursement date" value={form.sanctionDate} onChange={(v) => set('sanctionDate', v)} placeholder="DD/MM/YYYY" hint="Any past date is fine." />
              <Field label="First EMI date" value={form.firstEmiDate} onChange={(v) => set('firstEmiDate', v)} placeholder="DD/MM/YYYY" />
            </div>
          </section>

          <section>
            <h2 className="text-base font-bold mb-3">Late fee and bounce rules</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <Field label="Grace period (days)" value={form.graceDays} onChange={(v) => set('graceDays', v)} inputMode="numeric" />
              <SelectField
                label="Late fee"
                value={form.lateFeeType}
                onChange={(v) => set('lateFeeType', v as LateFeeType)}
                options={[
                  ['none', 'None'],
                  ['flat', 'Fixed ₹ per late EMI'],
                  ['perDay', '₹ per day late'],
                  ['percent', '% of the EMI'],
                ]}
              />
              <Field label="Late fee value" value={form.lateFeeValue} onChange={(v) => set('lateFeeValue', v)} inputMode="decimal" />
              <Field label="Bounce charge (₹)" value={form.bounceCharge} onChange={(v) => set('bounceCharge', v)} inputMode="decimal" />
              <TextAreaField label="Notes" value={form.notes} onChange={(v) => set('notes', v)} className="sm:col-span-2" />
            </div>
          </section>

          {!isEdit && (
            <section>
              <h2 className="text-base font-bold mb-3">Past EMIs</h2>
              {pastEmis.length === 0 ? (
                <p className="text-sm text-neutral-500 dark:text-neutral-400">
                  No EMI falls due on or before today with these dates. For a back-dated loan, set a
                  past sanction date and first EMI date.
                </p>
              ) : (
                <div className="space-y-3">
                  <p className="text-sm">
                    <strong>
                      {pastEmis.length} EMI{pastEmis.length === 1 ? '' : 's'}
                    </strong>{' '}
                    fell due on or before today ({fmtDate(pastEmis[0].dueDate)} to{' '}
                    {fmtDate(pastEmis[pastEmis.length - 1].dueDate)}).
                  </p>
                  <label className="flex items-center gap-2.5 text-sm font-medium cursor-pointer min-h-[40px]">
                    <input
                      type="checkbox"
                      checked={form.markPaid}
                      onChange={(e) => set('markPaid', e.target.checked)}
                      className="w-4 h-4 accent-[#121212] dark:accent-[#ffc61a]"
                    />
                    Mark past EMIs as already paid
                  </label>
                  {form.markPaid ? (
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <Field
                          label={`How many were paid (of ${pastEmis.length})`}
                          value={form.paidCount === '' ? String(pastEmis.length) : form.paidCount}
                          onChange={(v) => set('paidCount', v)}
                          inputMode="numeric"
                        />
                        <SelectField
                          label="Payment mode"
                          value={form.paidMode}
                          onChange={(v) => set('paidMode', v as PaymentMode)}
                          options={modeOpts}
                        />
                      </div>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400">
                        {paidCount} will be recorded as paid
                        {pastEmis.length - paidCount > 0
                          ? ` and ${pastEmis.length - paidCount} will show as overdue`
                          : ''}
                        .
                      </p>
                      <label className="flex items-center gap-2.5 text-sm font-medium cursor-pointer min-h-[40px]">
                        <input
                          type="checkbox"
                          checked={form.perEmi}
                          onChange={(e) => set('perEmi', e.target.checked)}
                          className="w-4 h-4 accent-[#121212] dark:accent-[#ffc61a]"
                        />
                        Set the payment date and mode of each EMI
                      </label>
                      {form.perEmi ? (
                        <div className="space-y-3 pt-1">
                          {pastEmis.slice(0, paidCount).map((inst) => (
                            <div
                              key={inst.no}
                              className="grid grid-cols-1 sm:grid-cols-[100px_1fr_1fr] gap-3 items-end border-t border-neutral-200 dark:border-neutral-800 pt-3"
                            >
                              <div className="flex sm:flex-col justify-between gap-0.5 text-sm">
                                <span className="text-xs text-neutral-500">EMI {inst.no}</span>
                                <strong className="font-mono tabular-nums">{inr(inst.amount)}</strong>
                              </div>
                              <Field
                                label="Paid on"
                                value={form.emiDates[String(inst.no)] ?? fmtDate(inst.dueDate)}
                                onChange={(v) =>
                                  setForm((prev) => ({
                                    ...prev,
                                    emiDates: { ...prev.emiDates, [String(inst.no)]: v },
                                  }))
                                }
                                placeholder="DD/MM/YYYY"
                              />
                              <SelectField
                                label="Mode"
                                value={form.emiModes[String(inst.no)] ?? form.paidMode}
                                onChange={(v) =>
                                  setForm((prev) => ({
                                    ...prev,
                                    emiModes: { ...prev.emiModes, [String(inst.no)]: v as PaymentMode },
                                  }))
                                }
                                options={modeOpts}
                              />
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-neutral-500 dark:text-neutral-400">
                          Each paid EMI is dated on its due date.
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">
                      All {pastEmis.length} will show as overdue until you record payments.
                    </p>
                  )}
                </div>
              )}
            </section>
          )}
        </div>

        <aside className="lg:sticky lg:top-20 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171719] p-5 space-y-4">
          <div className="bg-[#ffc61a] text-[#121212] border border-[#121212] rounded-xl px-4 py-3.5">
            <span className="text-xs font-semibold block">Monthly EMI</span>
            <strong className="text-3xl font-bold font-mono tracking-tight tabular-nums block mt-0.5">
              {inr(preview.emi)}
            </strong>
            <span className="text-xs text-[#3b3000] block mt-1">
              {METHOD_LABEL[form.method]} · {form.rate || '0'}% per {unit} ·{' '}
              {form.tenureMonths || '0'} months
            </span>
          </div>

          <InfoList
            pairs={[
              ['Net financed amount', inr(preview.principal)],
              ['Processing fee', inr(preview.processingFee)],
              ['Paid to dealer', inr(preview.netDisbursed)],
              ['Total interest', inr(preview.totalInterest)],
              ['Total payable', inr(preview.totalPayable)],
              ['Last EMI', preview.lastEmi !== preview.emi ? inr(preview.lastEmi) : ''],
            ]}
          />

          <button
            type="submit"
            className="w-full min-h-[48px] rounded-lg bg-[#121212] text-white dark:bg-[#ffc61a] dark:text-[#121212] text-sm font-bold hover:opacity-90 cursor-pointer"
          >
            {isEdit ? 'Save changes' : 'Create loan'}
          </button>
        </aside>
      </div>
    </form>
  );
}
