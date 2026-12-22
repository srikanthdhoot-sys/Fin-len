export const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

export const PAYMENT_MODES = ['Cash', 'UPI', 'Bank Transfer', 'Cheque'] as const;

export const STATUS_LABEL: Record<string, string> = {
  active: 'Active',
  overdue: 'Overdue',
  closed: 'Closed',
  seized: 'NPA / Seized',
};

export const METHOD_LABEL: Record<string, string> = {
  simple: 'Simple interest',
  flat: 'Flat rate',
  reducing: 'Reducing balance',
};

/** Small tolerance so floating-point paise residuals like 1e-10 never keep a paid loan open. */
export const MONEY_EPS = 0.01;

export function roundMoney(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Math.abs(rounded) < MONEY_EPS ? 0 : rounded;
}

export function groupIndian(intDigits: string): string {
  if (intDigits.length <= 3) return intDigits;
  const last3 = intDigits.slice(-3);
  const rest = intDigits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${rest},${last3}`;
}

/**
 * Formats INR using Indian grouping. Shows paise only when non-zero so a
 * balance like ₹0.40 is never disguised as ₹0.
 */
export function inr(value: number): string {
  const safe = Number.isFinite(value) ? roundMoney(value) : 0;
  const neg = safe < 0;
  const abs = Math.abs(safe);
  const hasPaise = Math.abs(abs - Math.round(abs)) >= MONEY_EPS;
  if (hasPaise) {
    const fixed = abs.toFixed(2);
    const [whole, frac] = fixed.split('.');
    return `${neg ? '-' : ''}₹${groupIndian(whole)}.${frac}`;
  }
  return `${neg ? '-' : ''}₹${groupIndian(String(Math.round(abs)))}`;
}

/**
 * Strictly parses a non-negative monetary/numeric input string.
 * Rejects negative values, multiple decimal points, or non-numeric garbage.
 */
export function parseStrictAmount(text: string): number | null {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) return 0;
  // Remove currency symbol, spaces, and commas only
  const normalized = trimmed.replace(/[₹,\s]/g, '');
  if (!/^\d+(\.\d+)?$/.test(normalized)) {
    return null;
  }
  const value = Number.parseFloat(normalized);
  if (!Number.isFinite(value) || value < 0) return null;
  return value;
}

/** Safe non-negative numeric parser for live previews (never turns negatives positive). */
export function parseAmount(text: string): number {
  const parsed = parseStrictAmount(text);
  return parsed !== null && parsed > 0 ? parsed : 0;
}

const pad = (n: number) => String(n).padStart(2, '0');

export function toISO(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function todayISO(): string {
  return toISO(new Date());
}

function utc(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1);
}

function fromUTC(ms: number): string {
  const date = new Date(ms);
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

export function daysBetween(from: string, to: string): number {
  return Math.round((utc(to) - utc(from)) / 86_400_000);
}

export function addDays(iso: string, days: number): string {
  return fromUTC(utc(iso) + days * 86_400_000);
}

export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const total = (y ?? 1970) * 12 + ((m ?? 1) - 1) + months;
  const year = Math.floor(total / 12);
  const month = ((total % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return `${year}-${pad(month + 1)}-${pad(Math.min(d ?? 1, lastDay))}`;
}

export function fmtDate(iso?: string): string {
  if (!iso) return '';
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function monthKey(iso: string): string {
  return iso.slice(0, 7);
}

export function monthLabel(key: string): string {
  const [y, m] = key.split('-');
  const name = MONTHS[Number(m) - 1] ?? m;
  return `${name} ${y}`;
}

/**
 * Strictly parses YYYY-MM-DD or DD/MM/YYYY (also DD-MM-YYYY, DD.MM.YYYY).
 * Rejects trailing garbage such as "2026-01-05xyz" and invalid dates like 31/02/2026.
 */
export function parseDate(text: string): string | null {
  const value = String(text ?? '').trim();
  if (!value) return null;
  let y: number;
  let m: number;
  let d: number;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
  const indian = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(value);
  if (iso) {
    y = Number(iso[1]);
    m = Number(iso[2]);
    d = Number(iso[3]);
  } else if (indian) {
    d = Number(indian[1]);
    m = Number(indian[2]);
    y = Number(indian[3]);
  } else {
    return null;
  }
  const check = new Date(Date.UTC(y, m - 1, d));
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== m - 1 ||
    check.getUTCDate() !== d
  ) {
    return null;
  }
  return `${y}-${pad(m)}-${pad(d)}`;
}

export function fmtDateTime(timestamp?: string | null): string {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '';
  const hours = date.getHours();
  const h12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${fmtDate(toISO(date))}, ${h12}:${pad(date.getMinutes())} ${hours < 12 ? 'am' : 'pm'}`;
}

export function phoneDigits(phone: string): string {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

export function canDial(phone: string): boolean {
  return phoneDigits(phone).length === 10;
}

export function waLink(phone: string, text: string): string {
  return `https://wa.me/91${phoneDigits(phone)}?text=${encodeURIComponent(text)}`;
}

let counter = 0;
export function uid(prefix: string): string {
  counter += 1;
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36)}${Math.floor(Math.random() * 1e9).toString(36)}`;
}
