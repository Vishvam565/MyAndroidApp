import { useRef, useState, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';

import { Badge, Button, Card, Icon } from '@/components';
import { ROUTES } from '@/constants';
import { useDatabaseHealth, useTheme } from '@/hooks';
import {
  BACKUP_SCHEMA_VERSION,
  createAttendanceBackup,
  downloadBlobOffline,
  restoreAttendanceBackup,
  validateAndParseBackupJson,
  type AttendanceBackupPayload,
  type BackupSummary,
  type RestoreMode,
} from '@/services';
import { cn } from '@/utils';

export function BackupStatusCard() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const { health, isLoading, refresh } = useDatabaseHealth();
  const { setTheme } = useTheme();

  const [isExporting, setIsExporting] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);

  const [backupSuccessMessage, setBackupSuccessMessage] = useState<string | null>(null);
  const [restoreSuccessMessage, setRestoreSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [pendingPayload, setPendingPayload] = useState<AttendanceBackupPayload | null>(null);
  const [pendingSummary, setPendingSummary] = useState<BackupSummary | null>(null);
  const [restoreMode, setRestoreMode] = useState<RestoreMode>('replace');
  const [overwriteConfirmed, setOverwriteConfirmed] = useState(false);

  const existingHasData =
    (health?.counts.profiles ?? 0) > 0 ||
    (health?.counts.subjects ?? 0) > 0 ||
    (health?.counts.attendanceRecords ?? 0) > 0;

  const handleExportBackup = async () => {
    setErrorMessage(null);
    setBackupSuccessMessage(null);
    setIsExporting(true);

    try {
      const { json, filename, summary } = await createAttendanceBackup();
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      downloadBlobOffline(blob, filename);
      setBackupSuccessMessage(
        `Backup created offline (${filename}): ${summary.subjectsCount} subjects, ${summary.timetableSessionsCount} sessions, ${summary.attendanceRecordsCount} attendance records, and ${summary.timetableExceptionsCount} exceptions.`,
      );
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to generate JSON backup from IndexedDB.',
      );
    } finally {
      setIsExporting(false);
    }
  };

  const handleSelectBackupFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Clear input value so re-selecting the same file triggers onChange cleanly
    event.target.value = '';
    if (!file) return;

    setErrorMessage(null);
    setRestoreSuccessMessage(null);
    setPendingPayload(null);
    setPendingSummary(null);
    setOverwriteConfirmed(false);
    setSelectedFileName(file.name);

    try {
      const text = await file.text();
      const validation = validateAndParseBackupJson(text);
      if (!validation.isValid || !validation.payload || !validation.summary) {
        setErrorMessage(
          validation.error ?? 'Selected file is not a valid AttendanceOS JSON backup.',
        );
        return;
      }

      setPendingPayload(validation.payload);
      setPendingSummary(validation.summary);
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not read the selected JSON backup file.',
      );
    }
  };

  const handleCancelImport = () => {
    setPendingPayload(null);
    setPendingSummary(null);
    setSelectedFileName(null);
    setOverwriteConfirmed(false);
    setErrorMessage(null);
  };

  const handleConfirmRestore = async () => {
    if (!pendingPayload || !overwriteConfirmed) return;

    setErrorMessage(null);
    setRestoreSuccessMessage(null);
    setIsRestoring(true);

    try {
      const result = await restoreAttendanceBackup(pendingPayload, {
        mode: restoreMode,
        confirmed: overwriteConfirmed,
      });

      setTheme(result.appliedSettings.theme);
      await refresh();

      setPendingPayload(null);
      setPendingSummary(null);
      setSelectedFileName(null);
      setOverwriteConfirmed(false);

      setRestoreSuccessMessage(
        `Backup restored safely (${result.mode === 'replace' ? 'Replaced local data' : 'Merged cleanly'}): ${result.counts.subjects} subjects, ${result.counts.timetableSessions} timetable sessions, ${result.counts.attendanceRecords} attendance records, and ${result.counts.timetableExceptions} exceptions.`,
      );
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error
          ? `Restore aborted without modifying existing data: ${err.message}`
          : 'Restore failed safely — existing local data was not modified.',
      );
    } finally {
      setIsRestoring(false);
    }
  };

  return (
    <div className="space-y-5">
      {errorMessage ? (
        <Card
          role="alert"
          className="flex items-start justify-between gap-3 border-red-300 bg-red-500/10 py-3.5"
        >
          <div className="flex items-start gap-2.5 text-xs font-bold text-red-700 dark:text-red-300">
            <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            aria-label="Dismiss error message"
            onClick={() => setErrorMessage(null)}
            className="text-red-700 dark:text-red-300"
          >
            <Icon name="x" className="h-4 w-4" />
          </button>
        </Card>
      ) : null}

      {backupSuccessMessage ? (
        <Card
          role="status"
          className="flex items-start justify-between gap-3 border-emerald-400/70 bg-emerald-500/10 py-3.5"
        >
          <div className="flex items-start gap-2.5 text-xs font-bold text-emerald-800 dark:text-emerald-200">
            <Icon name="check-circle" className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{backupSuccessMessage}</span>
          </div>
          <button
            type="button"
            aria-label="Dismiss backup message"
            onClick={() => setBackupSuccessMessage(null)}
            className="text-emerald-800 dark:text-emerald-200"
          >
            <Icon name="x" className="h-4 w-4" />
          </button>
        </Card>
      ) : null}

      {restoreSuccessMessage ? (
        <Card role="status" className="space-y-2.5 border-aos-yellow bg-aos-yellow/15 py-3.5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs font-bold text-aos-navy">
              <Icon name="check-circle" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
              <span>{restoreSuccessMessage}</span>
            </div>
            <button
              type="button"
              aria-label="Dismiss restore message"
              onClick={() => setRestoreSuccessMessage(null)}
              className="text-aos-navy"
            >
              <Icon name="x" className="h-4 w-4" />
            </button>
          </div>
          <div>
            <Link
              to={ROUTES.DASHBOARD}
              className="text-xs font-extrabold text-aos-navy underline decoration-aos-yellow decoration-2 underline-offset-4"
            >
              Open Restored Dashboard →
            </Link>
          </div>
        </Card>
      ) : null}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Export JSON Backup */}
        <Card className="space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-extrabold text-aos-navy">Export JSON Backup</h2>
              <p className="mt-0.5 text-xs text-aos-muted">
                Schema v{BACKUP_SCHEMA_VERSION} • Offline full snapshot
              </p>
            </div>
            <Badge variant={isLoading ? 'neutral' : health?.isReady ? 'success' : 'warning'}>
              {isLoading ? 'Checking...' : health?.isReady ? 'IndexedDB Ready' : 'Offline'}
            </Badge>
          </div>

          <p className="text-xs leading-relaxed text-aos-text">
            Downloads a portable JSON archive containing your Student Profile, Subjects, Timetable
            Sessions, Attendance Records, Timetable Exceptions, Holidays, and App Settings.
          </p>

          {health ? (
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl border border-aos-border bg-aos-bg/65 p-2.5">
                <p className="text-[10px] font-bold text-aos-muted">Subjects</p>
                <p className="mt-0.5 text-base font-black text-aos-navy">
                  {health.counts.subjects}
                </p>
              </div>
              <div className="rounded-xl border border-aos-border bg-aos-bg/65 p-2.5">
                <p className="text-[10px] font-bold text-aos-muted">Sessions</p>
                <p className="mt-0.5 text-base font-black text-aos-navy">
                  {health.counts.timetableSlots}
                </p>
              </div>
              <div className="rounded-xl border border-aos-border bg-aos-bg/65 p-2.5">
                <p className="text-[10px] font-bold text-aos-muted">Attendance</p>
                <p className="mt-0.5 text-base font-black text-aos-navy">
                  {health.counts.attendanceRecords}
                </p>
              </div>
              <div className="rounded-xl border border-aos-border bg-aos-bg/65 p-2.5">
                <p className="text-[10px] font-bold text-aos-muted">Exceptions</p>
                <p className="mt-0.5 text-base font-black text-aos-navy">
                  {health.counts.timetableExceptions}
                </p>
              </div>
              <div className="rounded-xl border border-aos-border bg-aos-bg/65 p-2.5">
                <p className="text-[10px] font-bold text-aos-muted">Profiles</p>
                <p className="mt-0.5 text-base font-black text-aos-navy">
                  {health.counts.profiles}
                </p>
              </div>
              <div className="rounded-xl border border-aos-border bg-aos-bg/65 p-2.5">
                <p className="text-[10px] font-bold text-aos-muted">DB Schema</p>
                <p className="mt-0.5 text-base font-black text-aos-navy">v{health.schemaVersion}</p>
              </div>
            </div>
          ) : null}

          <Button
            fullWidth
            size="lg"
            variant="primary"
            disabled={isExporting || isRestoring}
            onClick={handleExportBackup}
          >
            <Icon name="download" className="h-4.5 w-4.5" />
            {isExporting ? 'Generating Backup...' : 'Export Backup'}
          </Button>
        </Card>

        {/* Import JSON Backup */}
        <Card className="space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-extrabold text-aos-navy">
                Import &amp; Restore Backup
              </h2>
              <p className="mt-0.5 text-xs text-aos-muted">
                Validates structure &amp; schema before applying
              </p>
            </div>
            <Badge variant="primary">Safe Atomic Restore</Badge>
          </div>

          <p className="text-xs leading-relaxed text-aos-text">
            Select an exported <code className="font-mono">.json</code> backup file to inspect its
            summary before confirming. Existing data is never overwritten automatically or if an
            error occurs.
          </p>

          <input
            ref={fileInputRef}
            id="backup-file-input"
            type="file"
            accept=".json,application/json"
            onChange={handleSelectBackupFile}
            disabled={isRestoring}
            className="sr-only"
          />

          <Button
            fullWidth
            size="lg"
            variant="secondary"
            disabled={isRestoring}
            onClick={() => fileInputRef.current?.click()}
          >
            <Icon name="upload" className="h-4.5 w-4.5" />
            {selectedFileName ? `Choose Different File (${selectedFileName})` : 'Import Backup'}
          </Button>

          {pendingSummary && pendingPayload ? (
            <div className="space-y-3 rounded-2xl border border-aos-yellow bg-aos-bg/80 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-extrabold text-aos-navy">Backup Summary Preview</h3>
                <Badge variant="success">Schema v{pendingSummary.backupSchemaVersion} Valid</Badge>
              </div>

              <dl className="space-y-1.5 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-aos-muted">Student</dt>
                  <dd className="text-right font-bold text-aos-navy">
                    {pendingSummary.studentName}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-aos-muted">Academic Cohort</dt>
                  <dd className="text-right font-bold text-aos-navy">
                    {pendingSummary.collegeName} • {pendingSummary.semesterLabel}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-aos-muted">Created Date</dt>
                  <dd className="text-right font-semibold text-aos-navy">
                    {pendingSummary.createdAt.slice(0, 10)} (
                    {new Date(pendingSummary.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                    )
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-aos-muted">Goal / Theme</dt>
                  <dd className="text-right font-semibold text-aos-navy">
                    {pendingSummary.settings.defaultTargetPercentage}% •{' '}
                    {pendingSummary.settings.theme === 'dark' ? 'Dark Navy' : 'Warm Cream'}
                  </dd>
                </div>
              </dl>

              <div className="grid grid-cols-4 gap-1.5 text-center text-[11px]">
                <div className="rounded-lg border border-aos-border bg-aos-surface p-2">
                  <p className="text-aos-muted">Subjects</p>
                  <p className="font-black text-aos-navy">{pendingSummary.subjectsCount}</p>
                </div>
                <div className="rounded-lg border border-aos-border bg-aos-surface p-2">
                  <p className="text-aos-muted">Sessions</p>
                  <p className="font-black text-aos-navy">
                    {pendingSummary.timetableSessionsCount}
                  </p>
                </div>
                <div className="rounded-lg border border-aos-border bg-aos-surface p-2">
                  <p className="text-aos-muted">Records</p>
                  <p className="font-black text-aos-navy">
                    {pendingSummary.attendanceRecordsCount}
                  </p>
                </div>
                <div className="rounded-lg border border-aos-border bg-aos-surface p-2">
                  <p className="text-aos-muted">Exceptions</p>
                  <p className="font-black text-aos-navy">
                    {pendingSummary.timetableExceptionsCount}
                  </p>
                </div>
              </div>

              {pendingSummary.warnings.length > 0 ? (
                <div className="rounded-xl border border-aos-yellow/60 bg-aos-yellow/20 p-2.5 text-[11px] font-semibold text-aos-navy">
                  {pendingSummary.warnings.join(' ')}
                </div>
              ) : null}

              {/* Restore Mode Selector */}
              <div className="space-y-1.5">
                <p className="text-[11px] font-extrabold tracking-wider text-aos-muted uppercase">
                  Restore Strategy
                </p>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setRestoreMode('replace')}
                    className={cn(
                      'rounded-xl border p-2.5 text-left transition-colors',
                      restoreMode === 'replace'
                        ? 'border-aos-yellow bg-aos-yellow/25 text-aos-navy'
                        : 'border-aos-border bg-aos-surface text-aos-muted',
                    )}
                  >
                    <p className="font-extrabold text-aos-navy">Replace All Data</p>
                    <p className="mt-0.5 text-[10px]">Exact snapshot restore</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setRestoreMode('merge')}
                    className={cn(
                      'rounded-xl border p-2.5 text-left transition-colors',
                      restoreMode === 'merge'
                        ? 'border-aos-yellow bg-aos-yellow/25 text-aos-navy'
                        : 'border-aos-border bg-aos-surface text-aos-muted',
                    )}
                  >
                    <p className="font-extrabold text-aos-navy">Merge Safely</p>
                    <p className="mt-0.5 text-[10px]">Keep existing &amp; deduplicate</p>
                  </button>
                </div>
              </div>

              {existingHasData && restoreMode === 'replace' ? (
                <p className="rounded-xl border border-amber-400/70 bg-amber-500/15 px-3 py-2 text-[11px] font-bold text-amber-900 dark:text-amber-200">
                  Caution: Your device currently holds {health?.counts.subjects ?? 0} subject(s) and{' '}
                  {health?.counts.attendanceRecords ?? 0} attendance record(s). Replacing will
                  overwrite them cleanly inside an atomic rollback-safe transaction.
                </p>
              ) : null}

              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-aos-border bg-aos-surface p-2.5 text-xs">
                <input
                  type="checkbox"
                  checked={overwriteConfirmed}
                  onChange={(e) => setOverwriteConfirmed(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[#ffb900]"
                />
                <span className="font-semibold text-aos-navy">
                  I reviewed the backup summary and confirm restoring into local storage.
                </span>
              </label>

              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="flex-1"
                  disabled={isRestoring}
                  onClick={handleCancelImport}
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  className="flex-1"
                  disabled={!overwriteConfirmed || isRestoring}
                  onClick={handleConfirmRestore}
                >
                  {isRestoring ? 'Restoring...' : 'Confirm & Restore'}
                </Button>
              </div>
            </div>
          ) : null}
        </Card>
      </div>
    </div>
  );
}
