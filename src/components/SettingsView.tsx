import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import type { Firm, LedgerMeta, LedgerState } from '../types';
import type { CloudMetaSummary } from '../lib/cloud';
import { DEFAULT_REMINDER, HINDI_REMINDER, REMINDER_FIELDS } from '../lib/documents';
import { fmtDateTime } from '../lib/format';
import { hasSamples, hashPin, realData } from '../lib/storage';
import { GoogleSignInButton } from './GoogleSignInButton';
import { PWAInstallCard } from './PWAInstallButton';
import { ErrorBanner, Field, InfoList, SelectField, TextAreaField } from './ui';

export function SettingsView({
  state,
  meta,
  theme,
  onToggleTheme,
  onBackup,
  onRestoreFile,
  onExportLoans,
  onExportEntries,
  onImportCsvFile,
  onSaveFirms,
  onSaveReminder,
  onSaveBackupDays,
  onSaveStaffList,
  onSetPinHash,
  onLockNow,
  onClearSamples,
  onEraseAll,
  cloudUser,
  authReady,
  cloudMeta,
  cloudBusy,
  cloudError,
  onGoogleSignIn,
  onGoogleSignOut,
  onCloudBackup,
  onCloudRestore,
  onCloudDelete,
  onToggleAutoCloudBackup,
}: {
  state: LedgerState;
  meta: LedgerMeta;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onBackup: () => void;
  onRestoreFile: (file: File) => void;
  onExportLoans: () => void;
  onExportEntries: () => void;
  onImportCsvFile: (file: File) => void;
  onSaveFirms: (firms: Firm[]) => void;
  onSaveReminder: (template: string) => void;
  onSaveBackupDays: (days: number) => void;
  onSaveStaffList: (staff: string[]) => void;
  onSetPinHash: (pinHash: string | undefined) => void;
  onLockNow: () => void;
  onClearSamples: () => void;
  onEraseAll: () => void;
  cloudUser: User | null;
  authReady: boolean;
  cloudMeta: CloudMetaSummary | null;
  cloudBusy: boolean;
  cloudError: string | null;
  onGoogleSignIn: () => void;
  onGoogleSignOut: () => void;
  onCloudBackup: () => void;
  onCloudRestore: () => void;
  onCloudDelete: () => void;
  onToggleAutoCloudBackup: (enabled: boolean) => void;
}) {
  const [firms, setFirms] = useState<Firm[]>(() => state.firms.map((f) => ({ ...f })));
  const [reminder, setReminder] = useState(state.settings.reminderTemplate);
  const [backupDays, setBackupDays] = useState(String(state.settings.backupReminderDays ?? 7));
  const [newStaff, setNewStaff] = useState('');

  // PIN management state
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [pinSavedMsg, setPinSavedMsg] = useState('');

  useEffect(() => {
    setFirms(state.firms.map((f) => ({ ...f })));
  }, [state.firms]);

  useEffect(() => {
    setReminder(state.settings.reminderTemplate);
  }, [state.settings.reminderTemplate]);

  useEffect(() => {
    setBackupDays(String(state.settings.backupReminderDays ?? 7));
  }, [state.settings.backupReminderDays]);

  const real = realData(state);
  const samplesExist = hasSamples(state);
  const staffList = state.settings.staffList ?? [];
  const auditLog = state.auditLog ?? [];
  const hasPin = Boolean(state.settings.pinHash);

  const updateFirm = (id: string, key: keyof Firm, value: string) => {
    setFirms((prev) => prev.map((f) => (f.id === id ? { ...f, [key]: value } : f)));
  };

  const handleAddStaff = () => {
    const trimmed = newStaff.trim();
    if (!trimmed) return;
    if (staffList.some((s) => s.toLowerCase() === trimmed.toLowerCase())) {
      setNewStaff('');
      return;
    }
    onSaveStaffList([...staffList, trimmed]);
    setNewStaff('');
  };

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError('');
    setPinSavedMsg('');
    if (hasPin) {
      const currHash = await hashPin(currentPin);
      if (currHash !== state.settings.pinHash) {
        setPinError('Current PIN is incorrect.');
        return;
      }
    }
    if (!/^\d{4}$/.test(newPin)) {
      setPinError('Enter a 4-digit numeric PIN.');
      return;
    }
    if (newPin !== confirmPin) {
      setPinError('New PIN and confirmation do not match.');
      return;
    }
    const nextHash = await hashPin(newPin);
    onSetPinHash(nextHash);
    setCurrentPin('');
    setNewPin('');
    setConfirmPin('');
    setPinSavedMsg('App PIN lock updated.');
  };

  const handleRemovePin = async () => {
    setPinError('');
    setPinSavedMsg('');
    if (!hasPin) return;
    const currHash = await hashPin(currentPin);
    if (currHash !== state.settings.pinHash) {
      setPinError('Enter your current PIN to turn off the lock.');
      return;
    }
    onSetPinHash(undefined);
    setCurrentPin('');
    setNewPin('');
    setConfirmPin('');
    setPinSavedMsg('App PIN lock turned off.');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Backup &amp; settings</h1>
        <div className="flex flex-wrap gap-2">
          {hasPin && (
            <button
              type="button"
              onClick={onLockNow}
              className="px-3.5 py-2 min-h-[40px] rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#171719] text-sm font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
            >
              Lock app now
            </button>
          )}
          <button
            type="button"
            onClick={onToggleTheme}
            className="px-3.5 py-2 min-h-[40px] rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#171719] text-sm font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
          >
            Switch to {theme === 'dark' ? 'light' : 'dark'} mode
          </button>
        </div>
      </div>

      {samplesExist && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-neutral-400 dark:border-neutral-600 bg-white dark:bg-[#171719] px-4 py-3 text-sm">
          <span className="text-neutral-600 dark:text-neutral-300">
            Example loans are shown for demonstration and are excluded from backups and CSV exports.
          </span>
          <button
            type="button"
            onClick={onClearSamples}
            className="px-3.5 py-1.5 min-h-[38px] rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer whitespace-nowrap"
          >
            Clear examples
          </button>
        </div>
      )}

      <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171719] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold">Google Cloud backup</h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
              Sign in with Google to store a private encrypted copy of your real loans, customers, and entries in Google Cloud (Firestore) and restore across devices.
            </p>
          </div>
          {cloudUser && (
            <button
              type="button"
              onClick={onGoogleSignOut}
              disabled={cloudBusy}
              className="px-3.5 py-1.5 min-h-[38px] rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              Sign out
            </button>
          )}
        </div>

        <ErrorBanner errors={cloudError ? [cloudError] : []} />

        {!authReady ? (
          <p className="text-xs text-neutral-500">Checking Google sign-in status…</p>
        ) : !cloudUser ? (
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <GoogleSignInButton onClick={onGoogleSignIn} disabled={cloudBusy} />
            <span className="text-xs text-neutral-500 dark:text-neutral-400">
              Your local browser ledger keeps working offline even without signing in.
            </span>
          </div>
        ) : (
          <div className="space-y-4">
            <InfoList
              pairs={[
                [
                  'Signed in as',
                  [cloudUser.displayName, cloudUser.email].filter(Boolean).join(' · ') || cloudUser.uid,
                ],
                [
                  'Cloud backup',
                  cloudMeta
                    ? `${cloudMeta.loansCount} loan${cloudMeta.loansCount === 1 ? '' : 's'} · ${cloudMeta.customersCount} customer${cloudMeta.customersCount === 1 ? '' : 's'} · ${cloudMeta.entriesCount} entr${cloudMeta.entriesCount === 1 ? 'y' : 'ies'}`
                    : 'No cloud backup saved yet',
                ],
                [
                  'Last synced to cloud',
                  cloudMeta?.updatedAtIso
                    ? fmtDateTime(cloudMeta.updatedAtIso)
                    : meta.lastCloudBackupAt
                      ? fmtDateTime(meta.lastCloudBackupAt)
                      : 'Never',
                ],
              ]}
            />

            <label className="flex items-start gap-2.5 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(meta.autoCloudBackup)}
                disabled={cloudBusy}
                onChange={(e) => onToggleAutoCloudBackup(e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-[#121212] dark:accent-[#ffc61a]"
              />
              <span>
                <span className="font-medium block">Automatically back up changes</span>
                <span className="text-xs text-neutral-500 dark:text-neutral-400">
                  Syncs only changed real records a few seconds after edits while signed in (example loans are skipped).
                </span>
              </span>
            </label>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onCloudBackup}
                disabled={cloudBusy}
                className="px-4 py-2 min-h-[42px] rounded-lg bg-[#121212] text-white dark:bg-[#ffc61a] dark:text-[#121212] text-sm font-semibold hover:opacity-90 cursor-pointer disabled:opacity-60"
              >
                {cloudBusy ? 'Syncing…' : 'Back up to cloud now'}
              </button>
              <button
                type="button"
                onClick={onCloudRestore}
                disabled={cloudBusy || !cloudMeta}
                className="px-4 py-2 min-h-[42px] rounded-lg border border-neutral-300 dark:border-neutral-700 text-sm font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer disabled:opacity-50"
              >
                Restore from cloud
              </button>
              {cloudMeta && (
                <button
                  type="button"
                  onClick={onCloudDelete}
                  disabled={cloudBusy}
                  className="px-4 py-2 min-h-[42px] rounded-lg border border-[#b3261e]/50 text-[#b3261e] dark:text-[#ff8a7a] text-sm font-semibold hover:bg-[#fdecea] dark:hover:bg-[#3a1714] cursor-pointer disabled:opacity-50"
                >
                  Delete cloud backup
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      <PWAInstallCard />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171719] p-5 space-y-4">
          <div>
            <h2 className="text-base font-bold">Backup &amp; reminder</h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
              This ledger is saved only in this browser on this device. Download a backup file regularly.
            </p>
          </div>
          <InfoList
            pairs={[
              ['Saved in browser', `${real.loans.length} real loans · ${real.entries.length} entries`],
              ['Last change', fmtDateTime(state.updatedAt)],
              ['Last backup file', meta.lastBackupAt ? fmtDateTime(meta.lastBackupAt) : 'Never'],
            ]}
          />
          <div className="flex items-end gap-2">
            <SelectField
              label="Nudge me if not backed up for"
              value={backupDays}
              onChange={(v) => {
                setBackupDays(v);
                onSaveBackupDays(Number(v));
              }}
              options={[
                ['1', '1 day'],
                ['3', '3 days'],
                ['7', '7 days (recommended)'],
                ['14', '14 days'],
                ['30', '30 days'],
              ]}
              className="flex-1"
            />
          </div>
          {meta.saveFailed && (
            <p className="text-xs font-semibold text-[#b3261e] dark:text-[#ff8a7a]">
              Browser storage is full or blocked. Download a backup immediately.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onBackup}
              className="px-4 py-2 min-h-[42px] rounded-lg bg-[#121212] text-white dark:bg-[#ffc61a] dark:text-[#121212] text-sm font-semibold hover:opacity-90 cursor-pointer"
            >
              Backup now
            </button>
            <label className="px-4 py-2 min-h-[42px] inline-flex items-center rounded-lg border border-neutral-300 dark:border-neutral-700 text-sm font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer">
              Restore from backup file
              <input
                type="file"
                accept=".json,application/json"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) onRestoreFile(file);
                }}
              />
            </label>
          </div>
        </section>

        <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171719] p-5 space-y-4">
          <div>
            <h2 className="text-base font-bold">Spreadsheet (CSV)</h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
              Exports open cleanly in Excel or Google Sheets (includes collector/staff name). Import reads matching column names.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 pt-2">
            <button
              type="button"
              onClick={onExportLoans}
              className="px-4 py-2 min-h-[42px] rounded-lg border border-neutral-300 dark:border-neutral-700 text-sm font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
            >
              Export loans
            </button>
            <button
              type="button"
              onClick={onExportEntries}
              className="px-4 py-2 min-h-[42px] rounded-lg border border-neutral-300 dark:border-neutral-700 text-sm font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
            >
              Export ledger entries
            </button>
            <label className="px-4 py-2 min-h-[42px] inline-flex items-center rounded-lg border border-neutral-300 dark:border-neutral-700 text-sm font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer">
              Import CSV
              <input
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) onImportCsvFile(file);
                }}
              />
            </label>
          </div>
        </section>
      </div>

      <section className="space-y-3">
        <div>
          <h2 className="text-base font-bold">Lending firms &amp; reminder language</h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
            UPI and bank details appear in reminders; pick English, Hindi, or a custom message separately for each firm.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {firms.map((f) => (
            <div
              key={f.id}
              className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171719] p-4 space-y-3"
            >
              <Field label="Firm name" value={f.name} onChange={(v) => updateFirm(f.id, 'name', v)} />
              <Field label="UPI ID" value={f.upiId} onChange={(v) => updateFirm(f.id, 'upiId', v)} />
              <Field
                label="Bank details"
                value={f.bankDetails}
                onChange={(v) => updateFirm(f.id, 'bankDetails', v)}
                placeholder="Bank, account no., IFSC"
              />
              <Field label="Phone" value={f.phone} onChange={(v) => updateFirm(f.id, 'phone', v)} inputMode="tel" />
              <Field label="Address" value={f.address} onChange={(v) => updateFirm(f.id, 'address', v)} />
              <SelectField
                label="WhatsApp reminder language"
                value={f.reminderLang ?? 'en'}
                onChange={(v) => updateFirm(f.id, 'reminderLang', v)}
                options={[
                  ['en', 'English (standard)'],
                  ['hi', 'Hindi (हिन्दी)'],
                  ['custom', 'Custom template for this firm'],
                ]}
              />
              {f.reminderLang === 'custom' && (
                <TextAreaField
                  label="Custom message"
                  value={f.reminderTemplate ?? ''}
                  onChange={(v) => updateFirm(f.id, 'reminderTemplate', v)}
                  rows={3}
                  placeholder={DEFAULT_REMINDER}
                />
              )}
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={() =>
            onSaveFirms(
              firms.map((f, i) => ({
                ...f,
                name: f.name.trim() || state.firms[i]?.name || f.id,
              })),
            )
          }
          className="px-4 py-2 min-h-[42px] rounded-lg bg-[#121212] text-white dark:bg-[#ffc61a] dark:text-[#121212] text-sm font-semibold hover:opacity-90 cursor-pointer"
        >
          Save firms
        </button>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171719] p-5 space-y-3">
          <h2 className="text-base font-bold">Collection agents / staff</h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Names added here appear as one-tap choices when recording payments and on the daily Cashbook.
          </p>
          <div className="flex gap-2">
            <div className="flex-1">
              <Field
                label="Add agent name"
                value={newStaff}
                onChange={setNewStaff}
                placeholder="e.g. Rajesh"
              />
            </div>
            <button
              type="button"
              onClick={handleAddStaff}
              className="self-end px-4 min-h-[44px] rounded-lg bg-[#121212] text-white dark:bg-[#ffc61a] dark:text-[#121212] text-sm font-semibold cursor-pointer"
            >
              Add
            </button>
          </div>
          {staffList.length > 0 ? (
            <div className="flex flex-wrap gap-2 pt-1">
              {staffList.map((name) => (
                <span
                  key={name}
                  className="inline-flex items-center gap-2 px-3 py-1 rounded-md border border-neutral-300 dark:border-neutral-700 text-xs font-medium"
                >
                  {name}
                  <button
                    type="button"
                    aria-label={`Remove ${name}`}
                    onClick={() => onSaveStaffList(staffList.filter((s) => s !== name))}
                    className="text-neutral-500 hover:text-[#b3261e] cursor-pointer"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          ) : (
            <p className="text-xs text-neutral-500">No staff added yet.</p>
          )}
        </section>

        <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171719] p-5 space-y-3">
          <h2 className="text-base font-bold">App PIN lock</h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            {hasPin
              ? 'PIN lock is active on this device. Enter your current PIN to change or remove it.'
              : 'Add a 4-digit PIN to protect this ledger on shared office phones or computers.'}
          </p>
          <ErrorBanner errors={pinError ? [pinError] : []} />
          {pinSavedMsg && (
            <p className="text-xs font-semibold text-[#0b6b3a] dark:text-[#5fd08f]">{pinSavedMsg}</p>
          )}
          <form onSubmit={handleSavePin} className="space-y-3">
            {hasPin && (
              <Field
                label="Current 4-digit PIN"
                value={currentPin}
                onChange={(v) => setCurrentPin(v.replace(/\D/g, '').slice(0, 4))}
                inputMode="numeric"
                maxLength={4}
              />
            )}
            <div className="grid grid-cols-2 gap-3">
              <Field
                label="New 4-digit PIN"
                value={newPin}
                onChange={(v) => setNewPin(v.replace(/\D/g, '').slice(0, 4))}
                inputMode="numeric"
                maxLength={4}
              />
              <Field
                label="Confirm PIN"
                value={confirmPin}
                onChange={(v) => setConfirmPin(v.replace(/\D/g, '').slice(0, 4))}
                inputMode="numeric"
                maxLength={4}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                className="px-4 py-2 min-h-[40px] rounded-lg bg-[#121212] text-white dark:bg-[#ffc61a] dark:text-[#121212] text-sm font-semibold cursor-pointer"
              >
                {hasPin ? 'Change PIN' : 'Enable PIN lock'}
              </button>
              {hasPin && (
                <button
                  type="button"
                  onClick={handleRemovePin}
                  className="px-4 py-2 min-h-[40px] rounded-lg border border-neutral-300 dark:border-neutral-700 text-sm font-semibold cursor-pointer"
                >
                  Disable PIN
                </button>
              )}
            </div>
          </form>
        </section>
      </div>

      <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171719] p-5 space-y-3">
        <h2 className="text-base font-bold">Default English reminder message</h2>
        <TextAreaField
          label="Template used when a firm is set to English"
          value={reminder}
          onChange={setReminder}
          rows={4}
        />
        <p className="text-xs text-neutral-500 dark:text-neutral-400">
          Available fields:{' '}
          {REMINDER_FIELDS.map((token) => (
            <code
              key={token}
              className="inline-block mr-1.5 mb-1 px-1.5 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800 font-mono text-[11px]"
            >
              {token}
            </code>
          ))}
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onSaveReminder(reminder.trim() || DEFAULT_REMINDER)}
            className="px-4 py-2 min-h-[42px] rounded-lg bg-[#121212] text-white dark:bg-[#ffc61a] dark:text-[#121212] text-sm font-semibold hover:opacity-90 cursor-pointer"
          >
            Save message
          </button>
          <button
            type="button"
            onClick={() => setReminder(DEFAULT_REMINDER)}
            className="px-4 py-2 min-h-[42px] rounded-lg border border-neutral-300 dark:border-neutral-700 text-sm font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
          >
            Use English standard
          </button>
          <button
            type="button"
            onClick={() => setReminder(HINDI_REMINDER)}
            className="px-4 py-2 min-h-[42px] rounded-lg border border-neutral-300 dark:border-neutral-700 text-sm font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
          >
            Preview Hindi template
          </button>
        </div>
      </section>

      <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171719] p-5 space-y-3">
        <h2 className="text-base font-bold">Recent activity log</h2>
        {auditLog.length > 0 ? (
          <div className="divide-y divide-neutral-200 dark:divide-neutral-800 max-h-64 overflow-y-auto text-sm">
            {auditLog.slice(0, 50).map((item) => (
              <div key={item.id} className="py-2 flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <span className="font-semibold">{item.action}</span>
                  {item.detail && (
                    <span className="text-neutral-500 dark:text-neutral-400"> · {item.detail}</span>
                  )}
                </div>
                <span className="text-xs font-mono text-neutral-500">{fmtDateTime(item.at)}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-neutral-500">
            Edits, deletions, settlements, and security changes will appear here automatically.
          </p>
        )}
      </section>

      <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171719] p-5 space-y-3">
        <h2 className="text-base font-bold">Start over</h2>
        <div className="flex flex-wrap gap-2">
          {samplesExist && (
            <button
              type="button"
              onClick={onClearSamples}
              className="px-4 py-2 min-h-[42px] rounded-lg border border-neutral-300 dark:border-neutral-700 text-sm font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
            >
              Clear examples
            </button>
          )}
          <button
            type="button"
            onClick={onEraseAll}
            className="px-4 py-2 min-h-[42px] rounded-lg border border-[#b3261e]/50 text-[#b3261e] dark:text-[#ff8a7a] text-sm font-semibold hover:bg-[#fdecea] dark:hover:bg-[#3a1714] cursor-pointer"
          >
            Erase everything in this browser
          </button>
        </div>
      </section>
    </div>
  );
}
