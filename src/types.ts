export type FirmId = string;
export type InterestMethod = 'simple' | 'flat' | 'reducing';
export type LateFeeType = 'none' | 'flat' | 'perDay' | 'percent';
export type HypothecationStatus = 'pending' | 'marked' | 'released';
export type PaymentMode = 'Cash' | 'UPI' | 'Bank Transfer' | 'Cheque';
export type EntryType = 'payment' | 'charge' | 'waiver';
export type ChargeKind = 'bounce' | 'late' | 'other';
export type LoanStatus = 'active' | 'overdue' | 'closed' | 'seized';
export type InstallmentState = 'paid' | 'overdue' | 'due' | 'partial' | 'upcoming';
export type LedgerKind = 'opening' | 'payment' | 'waiver' | 'charge' | 'lateFee';

export interface Firm {
  id: FirmId;
  name: string;
  upiId: string;
  bankDetails: string;
  phone: string;
  address: string;
  reminderLang?: 'en' | 'hi' | 'custom';
  reminderTemplate?: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  idType: 'Aadhaar' | 'PAN';
  idLast4: string;
  address: string;
  guarantorName: string;
  guarantorPhone: string;
  guarantorAddress: string;
  documentNotes: string;
  createdAt: string;
  sample?: boolean;
}

export interface Vehicle {
  makeModel: string;
  rcNumber: string;
  chassisNumber: string;
  engineNumber: string;
  dealerName: string;
  hypothecation: HypothecationStatus;
  insuranceExpiry?: string;
  permitExpiry?: string;
  fitnessExpiry?: string;
  form35Issued?: boolean;
  form35Date?: string;
  rcReceived?: boolean;
  nokVerified?: boolean;
}

export interface LoanTermsInput {
  vehiclePrice: number;
  downPayment: number;
  processingFeePct: number;
  rate: number;
  tenureMonths: number;
  method: InterestMethod;
}

export interface Loan extends LoanTermsInput {
  id: string;
  loanNo: string;
  firmId: FirmId;
  customerId: string;
  vehicle: Vehicle;
  sanctionDate: string;
  firstEmiDate: string;
  graceDays: number;
  lateFeeType: LateFeeType;
  lateFeeValue: number;
  bounceCharge: number;
  seized: boolean;
  seizedOn?: string;
  lastReminderSentAt?: string;
  notes: string;
  createdAt: string;
  sample?: boolean;
}

export interface LedgerEntry {
  id: string;
  loanId: string;
  date: string;
  type: EntryType;
  amount: number;
  mode?: PaymentMode;
  receiptNo?: string;
  chargeKind?: ChargeKind;
  collectedBy?: string;
  note: string;
  createdAt: string;
  sample?: boolean;
}

export interface AuditLogItem {
  id: string;
  at: string;
  action: string;
  detail: string;
}

export interface LedgerSettings {
  reminderTemplate: string;
  nextLoanNo: number;
  nextReceiptNo: number;
  staffList?: string[];
  pinHash?: string;
  backupReminderDays?: number;
}

export interface LedgerState {
  schema: 1;
  firms: Firm[];
  customers: Customer[];
  loans: Loan[];
  entries: LedgerEntry[];
  auditLog?: AuditLogItem[];
  settings: LedgerSettings;
  updatedAt: string;
}

export interface LedgerMeta {
  lastBackupAt: string | null;
  saveFailed: boolean;
  backupDismissedAt?: string | null;
  lastCloudBackupAt?: string | null;
  autoCloudBackup?: boolean;
}

export interface ComputedTerms {
  principal: number;
  processingFee: number;
  netDisbursed: number;
  totalInterest: number;
  totalPayable: number;
  emi: number;
  lastEmi: number;
}

export interface ScheduleRow {
  no: number;
  dueDate: string;
  amount: number;
  principal: number;
  interest: number;
  paid: number;
  paidOn?: string;
  state: InstallmentState;
  lateFee: number;
  daysLate: number;
}

export interface LedgerLine {
  id: string;
  entryId?: string;
  date: string;
  kind: LedgerKind;
  debit: number;
  credit: number;
  balance: number;
  label: string;
  detail: string;
}

export interface LoanView {
  loan: Loan;
  terms: ComputedTerms;
  schedule: ScheduleRow[];
  ledger: LedgerLine[];
  status: LoanStatus;
  paidTotal: number;
  waivedTotal: number;
  chargesTotal: number;
  autoLateFees: number;
  outstanding: number;
  chargesDue: number;
  overdueAmount: number;
  overdueCount: number;
  oldestOverdueDays: number;
  pendingCount: number;
  interestReceivable: number;
  principalOutstanding: number;
  next?: ScheduleRow;
  dueToday: boolean;
  closedOn?: string;
}

export interface LoanFormState {
  editId: string;
  firmId: FirmId;
  name: string;
  phone: string;
  idType: 'Aadhaar' | 'PAN';
  idLast4: string;
  address: string;
  guarantorName: string;
  guarantorPhone: string;
  guarantorAddress: string;
  documentNotes: string;
  makeModel: string;
  rcNumber: string;
  chassisNumber: string;
  engineNumber: string;
  dealerName: string;
  hypothecation: HypothecationStatus;
  insuranceExpiry: string;
  permitExpiry: string;
  fitnessExpiry: string;
  form35Issued: boolean;
  form35Date: string;
  rcReceived: boolean;
  nokVerified: boolean;
  vehiclePrice: string;
  downPayment: string;
  processingFeePct: string;
  rate: string;
  tenureMonths: string;
  method: InterestMethod;
  sanctionDate: string;
  firstEmiDate: string;
  graceDays: string;
  lateFeeType: LateFeeType;
  lateFeeValue: string;
  bounceCharge: string;
  notes: string;
  markPaid: boolean;
  paidCount: string;
  paidMode: PaymentMode;
  perEmi: boolean;
  emiDates: Record<string, string>;
  emiModes: Record<string, PaymentMode>;
}

export type ActiveTab = 'today' | 'loans' | 'reports' | 'settings';
export type ReportTab = 'firms' | 'cashbook' | 'monthly' | 'aging' | 'noc';
export type LoanSegment = 'schedule' | 'ledger' | 'details';

export type PageRoute =
  | { kind: 'loan'; id: string }
  | { kind: 'customer'; id: string; fromLoanId?: string }
  | { kind: 'form'; editId?: string }
  | null;

export interface ConfirmState {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
}
