import type { ReactNode } from 'react';
import type { Firm, LoanStatus } from '../types';
import { STATUS_LABEL } from '../lib/format';

export function RcPlate({ value }: { value?: string }) {
  if (!value) return null;
  return (
    <span className="inline-block bg-[#ffc61a] text-[#121212] border border-[#121212] rounded px-1.5 py-0.5 font-mono font-semibold text-xs tracking-wider whitespace-nowrap">
      {value}
    </span>
  );
}

/** Quiet, unboxed typographic status label (zero pill boxes). */
export function StatusText({ status, sample }: { status: LoanStatus; sample?: boolean }) {
  const color =
    status === 'overdue'
      ? 'text-[#b3261e] dark:text-[#ff8a7a]'
      : status === 'closed'
        ? 'text-[#0b6b3a] dark:text-[#5fd08f]'
        : status === 'seized'
          ? 'text-[#121212] dark:text-[#f4f4f2] font-bold'
          : 'text-[#525257] dark:text-[#a8a8b0]';
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${color}`}>
      <span>{STATUS_LABEL[status] ?? status}</span>
      {sample && (
        <>
          <span aria-hidden="true" className="text-neutral-400">·</span>
          <span className="font-normal text-neutral-500 dark:text-neutral-400">Example</span>
        </>
      )}
    </span>
  );
}

export function FirmFilter({
  firms,
  value,
  onChange,
  label = 'Filter by lending firm',
}: {
  firms: Firm[];
  value: string;
  onChange: (firmId: string) => void;
  label?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-neutral-200/70 dark:bg-neutral-800/80"
    >
      <button
        type="button"
        onClick={() => onChange('all')}
        aria-pressed={value === 'all'}
        className={`px-3.5 py-2 min-h-[38px] text-sm font-medium rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
          value === 'all'
            ? 'bg-white dark:bg-neutral-950 text-[#121212] dark:text-white shadow-xs'
            : 'text-neutral-600 dark:text-neutral-300 hover:text-[#121212] dark:hover:text-white'
        }`}
      >
        All firms
      </button>
      {firms.map((f) => (
        <button
          key={f.id}
          type="button"
          onClick={() => onChange(f.id)}
          aria-pressed={value === f.id}
          className={`px-3.5 py-2 min-h-[38px] text-sm font-medium rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
            value === f.id
              ? 'bg-white dark:bg-neutral-950 text-[#121212] dark:text-white shadow-xs'
              : 'text-neutral-600 dark:text-neutral-300 hover:text-[#121212] dark:hover:text-white'
          }`}
        >
          {f.name}
        </button>
      ))}
    </div>
  );
}

export function KpiTile({
  label,
  value,
  sub,
  tone = 'default',
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: 'default' | 'hero' | 'danger';
}) {
  const cls =
    tone === 'hero'
      ? 'bg-[#ffc61a] text-[#121212] border-[#121212]'
      : 'bg-white dark:bg-[#171719] text-[#121212] dark:text-[#f4f4f2] border-neutral-200 dark:border-neutral-800';
  const labelCls =
    tone === 'hero' ? 'text-[#3b3000]' : 'text-neutral-500 dark:text-neutral-400';
  const valCls =
    tone === 'danger' ? 'text-[#b3261e] dark:text-[#ff8a7a]' : '';
  return (
    <div className={`border rounded-xl p-4 flex flex-col gap-1 min-w-0 ${cls}`}>
      <span className={`text-xs font-medium ${labelCls}`}>{label}</span>
      <strong className={`text-xl sm:text-2xl font-bold tracking-tight font-mono tabular-nums break-words ${valCls}`}>
        {value}
      </strong>
      {sub && <span className={`text-xs ${labelCls}`}>{sub}</span>}
    </div>
  );
}

export function InfoList({ pairs }: { pairs: Array<[string, string | undefined | null]> }) {
  const visible = pairs.filter(([, v]) => v !== '' && v != null);
  if (!visible.length) return null;
  return (
    <dl className="divide-y divide-neutral-200 dark:divide-neutral-800">
      {visible.map(([k, v]) => (
        <div key={k} className="flex justify-between gap-4 py-2.5 text-sm">
          <dt className="text-neutral-500 dark:text-neutral-400 shrink-0">{k}</dt>
          <dd className="text-right font-medium text-[#121212] dark:text-[#f4f4f2] break-words whitespace-pre-line tabular-nums">
            {v}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function Field({
  label,
  value,
  onChange,
  placeholder,
  hint,
  inputMode,
  maxLength,
  className = '',
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  hint?: string;
  inputMode?: 'text' | 'decimal' | 'tel' | 'numeric' | 'search';
  maxLength?: number;
  className?: string;
}) {
  return (
    <label className={`flex flex-col gap-1.5 min-w-0 ${className}`}>
      <span className="text-xs font-semibold text-neutral-600 dark:text-neutral-300">{label}</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        inputMode={inputMode}
        maxLength={maxLength}
        className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#111113] text-[#121212] dark:text-[#f4f4f2] text-sm placeholder:text-neutral-400 focus:border-[#121212] dark:focus:border-[#ffc61a] focus:outline-none transition-colors"
      />
      {hint && <span className="text-xs text-neutral-500 dark:text-neutral-400">{hint}</span>}
    </label>
  );
}

export function SelectField({
  label,
  value,
  onChange,
  options,
  className = '',
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<[string, string]>;
  className?: string;
}) {
  return (
    <label className={`flex flex-col gap-1.5 min-w-0 ${className}`}>
      <span className="text-xs font-semibold text-neutral-600 dark:text-neutral-300">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#111113] text-[#121212] dark:text-[#f4f4f2] text-sm focus:border-[#121212] dark:focus:border-[#ffc61a] focus:outline-none transition-colors"
      >
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}

export function TextAreaField({
  label,
  value,
  onChange,
  rows = 2,
  placeholder,
  className = '',
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  placeholder?: string;
  className?: string;
}) {
  return (
    <label className={`flex flex-col gap-1.5 min-w-0 ${className}`}>
      <span className="text-xs font-semibold text-neutral-600 dark:text-neutral-300">{label}</span>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={rows}
        placeholder={placeholder}
        className="w-full px-3 py-2 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#111113] text-[#121212] dark:text-[#f4f4f2] text-sm placeholder:text-neutral-400 resize-y focus:border-[#121212] dark:focus:border-[#ffc61a] focus:outline-none transition-colors"
      />
    </label>
  );
}

export function ErrorBanner({ errors }: { errors: string[] }) {
  if (!errors.length) return null;
  return (
    <div
      role="alert"
      className="rounded-lg border border-[#b3261e]/40 bg-[#fdecea] dark:bg-[#3a1714] text-[#8c1d18] dark:text-[#ffb4aa] px-4 py-3 text-sm"
    >
      <ul className="list-disc pl-5 space-y-1">
        {errors.map((err, i) => (
          <li key={i} className="font-medium">
            {err}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function TableWrap({ children }: { children: ReactNode }) {
  return (
    <div className="w-full overflow-x-auto rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171719]">
      {children}
    </div>
  );
}

export function downloadFile(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const t = document.createElement('textarea');
      t.value = text;
      t.style.position = 'fixed';
      t.style.opacity = '0';
      document.body.appendChild(t);
      t.select();
      const ok = document.execCommand('copy');
      t.remove();
      return ok;
    } catch {
      return false;
    }
  }
}
