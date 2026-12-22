import type { Customer, Firm, LedgerEntry, LoanView } from '../types';
import { fmtDate, inr, roundMoney } from './format';

export const DEFAULT_REMINDER =
  'Namaste {name}, your EMI of {amount} for {vehicle} (Loan {loan_no}) with {firm} {due_phrase}. Total due now: {total_due}. Please pay today.{payment_info} - {firm}';

export const HINDI_REMINDER =
  'नमस्ते {name} जी, आपकी गाड़ी {vehicle} (लोन {loan_no}) की {firm} की किस्त {amount} {due_phrase_hi}। कुल बकाया राशि: {total_due}। कृपया समय पर भुगतान करें।{payment_info} - {firm}';

export const UPCOMING_REMINDER =
  'Namaste {name}, friendly reminder that your EMI of {amount} for {vehicle} (Loan {loan_no}) with {firm} is due on {due_date}. Please keep it ready.{payment_info} - {firm}';

export const UPCOMING_HINDI_REMINDER =
  'नमस्ते {name} जी, याद दिलाना है कि आपकी गाड़ी {vehicle} (लोन {loan_no}) की {firm} की किस्त {amount} तारीख {due_date} को देय है। कृपया भुगतान के लिए तैयार रखें।{payment_info} - {firm}';

export const REMINDER_FIELDS = [
  '{name}',
  '{firm}',
  '{amount}',
  '{due_date}',
  '{due_phrase}',
  '{due_phrase_hi}',
  '{total_due}',
  '{vehicle}',
  '{loan_no}',
  '{payment_info}',
];

function paymentInfo(firm: Firm): string {
  const parts = [
    firm.upiId ? `UPI: ${firm.upiId}` : '',
    firm.bankDetails ? `Bank: ${firm.bankDetails}` : '',
  ].filter(Boolean);
  return parts.length ? ` ${parts.join('. ')}.` : '';
}

export function resolveFirmTemplate(
  firm: Firm,
  globalTemplate: string,
  upcoming = false,
): string {
  if (firm.reminderLang === 'hi') {
    return upcoming ? UPCOMING_HINDI_REMINDER : HINDI_REMINDER;
  }
  if (firm.reminderLang === 'custom' && firm.reminderTemplate?.trim()) {
    return firm.reminderTemplate;
  }
  if (upcoming) return UPCOMING_REMINDER;
  return globalTemplate || DEFAULT_REMINDER;
}

export function fillReminder(
  template: string,
  view: LoanView,
  customer: Customer,
  firm: Firm,
  today: string,
  options?: { upcoming?: boolean },
): string {
  const next = view.next;
  const remainingNext = next ? Math.max(0, roundMoney(next.amount - next.paid)) : 0;
  const dueNow = roundMoney(view.overdueAmount + (view.dueToday && next ? remainingNext : 0));
  const dueDate = next?.dueDate ?? today;
  const isDueToday = view.dueToday && view.overdueAmount === 0;
  const isUpcoming = Boolean(options?.upcoming) || (!isDueToday && view.overdueAmount === 0 && Boolean(next && next.dueDate > today));

  let text = template;
  if (isDueToday && text.includes('was due on {due_date}')) {
    text = text.replace('was due on {due_date}', 'is due today ({due_date})');
  } else if (isUpcoming && text.includes('was due on {due_date}')) {
    text = text.replace('was due on {due_date}', 'is due on {due_date}');
  }

  const duePhraseEn = isDueToday
    ? `is due today (${fmtDate(dueDate)})`
    : isUpcoming
      ? `is due on ${fmtDate(dueDate)}`
      : `was due on ${fmtDate(dueDate)}`;

  const duePhraseHi = isDueToday
    ? `आज (${fmtDate(dueDate)}) देय है`
    : isUpcoming
      ? `${fmtDate(dueDate)} को देय है`
      : `${fmtDate(dueDate)} को बकाया थी`;

  const values: Record<string, string> = {
    '{name}': customer.name,
    '{firm}': firm.name,
    '{amount}': inr(next ? remainingNext : view.terms.emi),
    '{due_date}': fmtDate(dueDate),
    '{due_phrase}': duePhraseEn,
    '{due_phrase_hi}': duePhraseHi,
    '{total_due}': inr(dueNow > 0 ? roundMoney(dueNow + view.chargesDue) : remainingNext),
    '{vehicle}': view.loan.vehicle.rcNumber || view.loan.vehicle.makeModel || 'your vehicle',
    '{loan_no}': view.loan.loanNo,
    '{payment_info}': paymentInfo(firm),
  };

  return text.replace(/\{[a-z_]+\}/g, (key) => values[key] ?? key);
}

export function receiptText(
  entry: LedgerEntry,
  view: LoanView,
  customer: Customer,
  firm: Firm,
  balanceAfter: number,
): string {
  return [
    `${firm.name} - PAYMENT RECEIPT`,
    `Receipt no: ${entry.receiptNo ?? '-'}`,
    `Date: ${fmtDate(entry.date)}`,
    `Received from: ${customer.name}${customer.phone ? ` (${customer.phone})` : ''}`,
    `Loan: ${view.loan.loanNo} · ${view.loan.vehicle.makeModel} ${view.loan.vehicle.rcNumber}`.trim(),
    `Amount: ${inr(entry.amount)} by ${entry.mode ?? 'Cash'}`,
    entry.collectedBy ? `Collected by: ${entry.collectedBy}` : '',
    entry.note ? `Note: ${entry.note}` : '',
    `Balance after this payment: ${inr(Math.max(0, balanceAfter))}`,
    'Thank you.',
  ]
    .filter(Boolean)
    .join('\n');
}

export function nocText(
  view: LoanView,
  customer: Customer,
  firm: Firm,
  today: string,
): string {
  const v = view.loan.vehicle;
  return [
    firm.name,
    'NO OBJECTION CERTIFICATE / LOAN CLOSURE LETTER',
    `Date: ${fmtDate(today)}`,
    '',
    'To whomsoever it may concern,',
    '',
    `This is to certify that ${customer.name}, resident of ${customer.address || '-'}, had taken a vehicle loan (Loan no. ${view.loan.loanNo}) of ${inr(view.terms.principal)} from ${firm.name}, sanctioned on ${fmtDate(view.loan.sanctionDate)}, against the vehicle below:`,
    '',
    `Make / model: ${v.makeModel || '-'}`,
    `Registration (RC) no.: ${v.rcNumber || '-'}`,
    `Chassis no.: ${v.chassisNumber || '-'}`,
    `Engine no.: ${v.engineNumber || '-'}`,
    `Total repaid: ${inr(view.paidTotal)}`,
    '',
    `The loan has been repaid in full and closed on ${fmtDate(view.closedOn)}. No dues remain against this loan. ${firm.name} has no objection to the removal of its hypothecation from the registration certificate of the above vehicle.`,
    '',
    `For ${firm.name}`,
    'Authorised signatory',
  ].join('\n');
}

export function foreclosureText(
  view: LoanView,
  customer: Customer,
  firm: Firm,
  today: string,
  quote: {
    principalOutstanding: number;
    interestReceivable: number;
    chargesDue: number;
    rebate: number;
    netPayable: number;
    validDays: number;
  },
): string {
  return [
    `${firm.name} - FORECLOSURE QUOTE`,
    `Date: ${fmtDate(today)} (valid for ${quote.validDays} days)`,
    `Customer: ${customer.name}${customer.phone ? ` (${customer.phone})` : ''}`,
    `Loan: ${view.loan.loanNo} · ${view.loan.vehicle.rcNumber || view.loan.vehicle.makeModel}`.trim(),
    '',
    `Remaining principal: ${inr(quote.principalOutstanding)}`,
    `Remaining interest: ${inr(quote.interestReceivable)}`,
    `Pending charges / late fees: ${inr(quote.chargesDue)}`,
    quote.rebate > 0 ? `Early closure rebate / discount: -${inr(quote.rebate)}` : '',
    `Net foreclosure amount: ${inr(quote.netPayable)}`,
    paymentInfo(firm).trim(),
    '',
    `For ${firm.name}`,
  ]
    .filter(Boolean)
    .join('\n');
}
