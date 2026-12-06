import { DATABASE_SCHEMA_VERSION, DEFAULT_ATTENDANCE_TARGET } from '@/constants';
import { db, ensureDatabaseInitialized } from '@/database';
import { THEME_STORAGE_KEY, applyThemeToDocument, type ThemeMode } from '@/hooks/theme';
import type {
  AcademicHoliday,
  AttendanceRecord,
  Semester,
  StudentProfile,
  Subject,
  TimetableException,
  TimetableSlot,
} from '@/types';

export const BACKUP_FORMAT_IDENTIFIER = 'attendanceos-backup' as const;
export const BACKUP_SCHEMA_VERSION = 1;
export const APP_PREFERENCES_STORAGE_KEY = 'attendanceos-preferences';

export interface BackupAppSettings {
  theme: ThemeMode;
  defaultTargetPercentage: number;
  splitTheoryPractical: boolean;
  morningReminders: boolean;
  lowAttendanceAlerts: boolean;
}

export interface BackupDataset {
  studentProfile: StudentProfile | null;
  profiles: StudentProfile[];
  semesters: Semester[];
  subjects: Subject[];
  timetableSessions: TimetableSlot[];
  attendanceRecords: AttendanceRecord[];
  timetableExceptions: TimetableException[];
  holidays: AcademicHoliday[];
}

export interface AttendanceBackupPayload {
  format: typeof BACKUP_FORMAT_IDENTIFIER;
  backupSchemaVersion: number;
  databaseSchemaVersion: number;
  createdAt: string;
  data: BackupDataset;
  settings: BackupAppSettings;
}

export interface BackupSummary {
  backupSchemaVersion: number;
  databaseSchemaVersion: number;
  createdAt: string;
  studentName: string;
  collegeName: string;
  semesterLabel: string;
  profilesCount: number;
  semestersCount: number;
  subjectsCount: number;
  timetableSessionsCount: number;
  attendanceRecordsCount: number;
  timetableExceptionsCount: number;
  holidaysCount: number;
  duplicateIdsResolved: number;
  warnings: string[];
  settings: BackupAppSettings;
}

export interface ParsedBackupValidationResult {
  isValid: boolean;
  error?: string;
  payload?: AttendanceBackupPayload;
  summary?: BackupSummary;
}

export type RestoreMode = 'replace' | 'merge';

export interface RestoreBackupResult {
  mode: RestoreMode;
  restoredAt: string;
  counts: {
    profiles: number;
    semesters: number;
    subjects: number;
    timetableSessions: number;
    attendanceRecords: number;
    timetableExceptions: number;
    holidays: number;
  };
  duplicateIdsResolved: number;
  appliedSettings: BackupAppSettings;
}

const DEFAULT_PREFERENCES: Omit<BackupAppSettings, 'theme' | 'defaultTargetPercentage'> = {
  splitTheoryPractical: true,
  morningReminders: true,
  lowAttendanceAlerts: true,
};

function hasLocalStorage(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

export function loadStoredAppPreferences(
  defaultTargetPercentage = DEFAULT_ATTENDANCE_TARGET,
): BackupAppSettings {
  let theme: ThemeMode = 'light';
  let prefs = { ...DEFAULT_PREFERENCES };

  if (hasLocalStorage()) {
    const rawTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (rawTheme === 'dark' || rawTheme === 'light') {
      theme = rawTheme;
    }

    const rawPrefs = window.localStorage.getItem(APP_PREFERENCES_STORAGE_KEY);
    if (rawPrefs) {
      try {
        const parsed = JSON.parse(rawPrefs) as Partial<BackupAppSettings>;
        prefs = {
          splitTheoryPractical:
            typeof parsed.splitTheoryPractical === 'boolean'
              ? parsed.splitTheoryPractical
              : DEFAULT_PREFERENCES.splitTheoryPractical,
          morningReminders:
            typeof parsed.morningReminders === 'boolean'
              ? parsed.morningReminders
              : DEFAULT_PREFERENCES.morningReminders,
          lowAttendanceAlerts:
            typeof parsed.lowAttendanceAlerts === 'boolean'
              ? parsed.lowAttendanceAlerts
              : DEFAULT_PREFERENCES.lowAttendanceAlerts,
        };
      } catch {
        // Ignore malformed local preferences and keep defaults
      }
    }
  }

  return {
    theme,
    defaultTargetPercentage,
    ...prefs,
  };
}

export function saveAppPreferences(partial: Partial<BackupAppSettings>): BackupAppSettings {
  const current = loadStoredAppPreferences();
  const next: BackupAppSettings = {
    theme: partial.theme ?? current.theme,
    defaultTargetPercentage: partial.defaultTargetPercentage ?? current.defaultTargetPercentage,
    splitTheoryPractical: partial.splitTheoryPractical ?? current.splitTheoryPractical,
    morningReminders: partial.morningReminders ?? current.morningReminders,
    lowAttendanceAlerts: partial.lowAttendanceAlerts ?? current.lowAttendanceAlerts,
  };

  if (hasLocalStorage()) {
    window.localStorage.setItem(THEME_STORAGE_KEY, next.theme);
    window.localStorage.setItem(
      APP_PREFERENCES_STORAGE_KEY,
      JSON.stringify({
        splitTheoryPractical: next.splitTheoryPractical,
        morningReminders: next.morningReminders,
        lowAttendanceAlerts: next.lowAttendanceAlerts,
      }),
    );
  }
  applyThemeToDocument(next.theme);
  return next;
}

export function buildBackupFilename(createdAtISO: string): string {
  const datePart = createdAtISO.slice(0, 10) || new Date().toISOString().slice(0, 10);
  return `attendanceos-backup-v${BACKUP_SCHEMA_VERSION}-${datePart}.json`;
}

export async function createAttendanceBackup(): Promise<{
  payload: AttendanceBackupPayload;
  json: string;
  filename: string;
  summary: BackupSummary;
}> {
  await ensureDatabaseInitialized();

  const [
    profiles,
    semesters,
    subjects,
    timetableSessions,
    attendanceRecords,
    timetableExceptions,
    holidays,
  ] = await Promise.all([
    db.profiles.toArray(),
    db.semesters.toArray(),
    db.subjects.toArray(),
    db.timetableSlots.toArray(),
    db.attendanceRecords.toArray(),
    db.timetableExceptions.toArray(),
    db.holidays.toArray(),
  ]);

  const studentProfile = profiles[0] ?? null;
  const settings = loadStoredAppPreferences(
    studentProfile?.defaultTargetPercentage ?? DEFAULT_ATTENDANCE_TARGET,
  );
  const createdAt = new Date().toISOString();

  const payload: AttendanceBackupPayload = {
    format: BACKUP_FORMAT_IDENTIFIER,
    backupSchemaVersion: BACKUP_SCHEMA_VERSION,
    databaseSchemaVersion: DATABASE_SCHEMA_VERSION,
    createdAt,
    data: {
      studentProfile,
      profiles,
      semesters,
      subjects,
      timetableSessions,
      attendanceRecords,
      timetableExceptions,
      holidays,
    },
    settings,
  };

  const summary = buildSummaryFromPayload(payload, 0, []);
  const json = JSON.stringify(payload, null, 2);
  const filename = buildBackupFilename(createdAt);

  return { payload, json, filename, summary };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function deduplicateById<T extends { id: string }>(
  items: readonly T[],
): { items: T[]; duplicatesRemoved: number } {
  const byId = new Map<string, T>();
  let duplicatesRemoved = 0;

  for (const item of items) {
    if (byId.has(item.id)) {
      duplicatesRemoved += 1;
    }
    byId.set(item.id, item);
  }

  return {
    items: Array.from(byId.values()),
    duplicatesRemoved,
  };
}

function validateRecordArray<T extends { id: string }>(
  rawArray: unknown,
  label: string,
  validator: (item: Record<string, unknown>, index: number) => string | null,
): { items?: T[]; error?: string } {
  if (!Array.isArray(rawArray)) {
    return { error: `Incomplete backup file: "${label}" must be a list.` };
  }

  for (let i = 0; i < rawArray.length; i += 1) {
    const entry = rawArray[i];
    if (!isPlainObject(entry)) {
      return { error: `Invalid "${label}" entry at index ${i}: expected an object.` };
    }
    if (!isNonEmptyString(entry.id)) {
      return { error: `Invalid "${label}" entry at index ${i}: missing valid string "id".` };
    }
    const fieldError = validator(entry, i);
    if (fieldError) {
      return { error: fieldError };
    }
  }

  return { items: rawArray as T[] };
}

function buildSummaryFromPayload(
  payload: AttendanceBackupPayload,
  duplicateIdsResolved: number,
  warnings: string[],
): BackupSummary {
  const primary = payload.data.studentProfile ?? payload.data.profiles[0] ?? null;
  const activeSemester =
    payload.data.semesters.find((s) => s.isActive) ?? payload.data.semesters[0] ?? null;

  return {
    backupSchemaVersion: payload.backupSchemaVersion,
    databaseSchemaVersion: payload.databaseSchemaVersion,
    createdAt: payload.createdAt,
    studentName: primary?.studentName?.trim() || 'Student',
    collegeName: primary?.collegeName || 'Not specified',
    semesterLabel: primary?.semester || activeSemester?.name || 'Not specified',
    profilesCount: payload.data.profiles.length,
    semestersCount: payload.data.semesters.length,
    subjectsCount: payload.data.subjects.length,
    timetableSessionsCount: payload.data.timetableSessions.length,
    attendanceRecordsCount: payload.data.attendanceRecords.length,
    timetableExceptionsCount: payload.data.timetableExceptions.length,
    holidaysCount: payload.data.holidays.length,
    duplicateIdsResolved,
    warnings,
    settings: payload.settings,
  };
}

const VALID_ATTENDANCE_STATUSES = new Set(['PRESENT', 'ABSENT', 'CANCELLED', 'NOT_MARKED']);
const VALID_EXCEPTION_TYPES = new Set(['cancelled', 'rescheduled', 'extra']);

export function validateAndParseBackupJson(rawJson: string): ParsedBackupValidationResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return {
      isValid: false,
      error: 'Invalid JSON file: unable to parse backup contents.',
    };
  }

  if (!isPlainObject(parsed)) {
    return {
      isValid: false,
      error: 'Invalid backup structure: expected a JSON object at the root.',
    };
  }

  if (parsed.format !== BACKUP_FORMAT_IDENTIFIER) {
    return {
      isValid: false,
      error:
        'Unrecognized backup file format. Please select a valid AttendanceOS JSON backup file.',
    };
  }

  const schemaVersion = parsed.backupSchemaVersion;
  if (typeof schemaVersion !== 'number' || !Number.isInteger(schemaVersion)) {
    return {
      isValid: false,
      error: 'Invalid or missing backup schema version.',
    };
  }

  if (schemaVersion < 1 || schemaVersion > BACKUP_SCHEMA_VERSION) {
    return {
      isValid: false,
      error: `Unsupported backup schema version (v${schemaVersion}). This app supports v${BACKUP_SCHEMA_VERSION}.`,
    };
  }

  if (!isNonEmptyString(parsed.createdAt) || Number.isNaN(Date.parse(parsed.createdAt))) {
    return {
      isValid: false,
      error: 'Invalid or missing backup creation date.',
    };
  }

  if (!isPlainObject(parsed.data)) {
    return {
      isValid: false,
      error: 'Incomplete backup file: missing "data" section.',
    };
  }

  const rawData = parsed.data;

  // Accept either profiles array or standalone studentProfile
  const rawProfilesInput = Array.isArray(rawData.profiles)
    ? rawData.profiles
    : isPlainObject(rawData.studentProfile)
      ? [rawData.studentProfile]
      : null;

  if (!rawProfilesInput) {
    return {
      isValid: false,
      error: 'Incomplete backup file: missing student profile data.',
    };
  }

  const profilesCheck = validateRecordArray<StudentProfile>(
    rawProfilesInput,
    'profiles',
    (item, idx) => {
      if (!isNonEmptyString(item.collegeName) || !isNonEmptyString(item.department)) {
        return `Invalid student profile at index ${idx}: missing college or department.`;
      }
      if (!isNonEmptyString(item.semester)) {
        return `Invalid student profile at index ${idx}: missing semester.`;
      }
      return null;
    },
  );
  if (profilesCheck.error) return { isValid: false, error: profilesCheck.error };

  const semestersCheck = validateRecordArray<Semester>(
    rawData.semesters ?? [],
    'semesters',
    (item, idx) => {
      if (!isNonEmptyString(item.name) || !isNonEmptyString(item.startDate)) {
        return `Invalid semester entry at index ${idx}: missing name or startDate.`;
      }
      return null;
    },
  );
  if (semestersCheck.error) return { isValid: false, error: semestersCheck.error };

  const subjectsCheck = validateRecordArray<Subject>(rawData.subjects, 'subjects', (item, idx) => {
    if (!isNonEmptyString(item.code) || !isNonEmptyString(item.name)) {
      return `Invalid subject entry at index ${idx}: missing code or name.`;
    }
    return null;
  });
  if (subjectsCheck.error) return { isValid: false, error: subjectsCheck.error };

  const sessionsCheck = validateRecordArray<TimetableSlot>(
    rawData.timetableSessions,
    'timetableSessions',
    (item, idx) => {
      if (
        !isNonEmptyString(item.subjectId) ||
        typeof item.dayOfWeek !== 'number' ||
        item.dayOfWeek < 0 ||
        item.dayOfWeek > 6 ||
        !isNonEmptyString(item.startTime) ||
        !isNonEmptyString(item.endTime)
      ) {
        return `Invalid timetable session at index ${idx}: missing subjectId, dayOfWeek, startTime, or endTime.`;
      }
      return null;
    },
  );
  if (sessionsCheck.error) return { isValid: false, error: sessionsCheck.error };

  const attendanceCheck = validateRecordArray<AttendanceRecord>(
    rawData.attendanceRecords,
    'attendanceRecords',
    (item, idx) => {
      if (
        !isNonEmptyString(item.subjectId) ||
        !isNonEmptyString(item.slotId) ||
        !isNonEmptyString(item.date) ||
        !isNonEmptyString(item.status) ||
        !VALID_ATTENDANCE_STATUSES.has(item.status)
      ) {
        return `Invalid attendance record at index ${idx}: missing or invalid subjectId, slotId, date, or status.`;
      }
      return null;
    },
  );
  if (attendanceCheck.error) return { isValid: false, error: attendanceCheck.error };

  const exceptionsCheck = validateRecordArray<TimetableException>(
    rawData.timetableExceptions,
    'timetableExceptions',
    (item, idx) => {
      if (
        !isNonEmptyString(item.date) ||
        !isNonEmptyString(item.type) ||
        !VALID_EXCEPTION_TYPES.has(item.type)
      ) {
        return `Invalid timetable exception at index ${idx}: missing valid date or type.`;
      }
      return null;
    },
  );
  if (exceptionsCheck.error) return { isValid: false, error: exceptionsCheck.error };

  const holidaysCheck = validateRecordArray<AcademicHoliday>(
    rawData.holidays ?? [],
    'holidays',
    (item, idx) => {
      if (!isNonEmptyString(item.date) || !isNonEmptyString(item.title)) {
        return `Invalid holiday entry at index ${idx}: missing date or title.`;
      }
      return null;
    },
  );
  if (holidaysCheck.error) return { isValid: false, error: holidaysCheck.error };

  // Deduplicate duplicate IDs safely
  const dedupProfiles = deduplicateById(profilesCheck.items ?? []);
  const dedupSemesters = deduplicateById(semestersCheck.items ?? []);
  const dedupSubjects = deduplicateById(subjectsCheck.items ?? []);
  const dedupSessions = deduplicateById(sessionsCheck.items ?? []);
  const dedupAttendanceById = deduplicateById(attendanceCheck.items ?? []);
  const dedupExceptions = deduplicateById(exceptionsCheck.items ?? []);
  const dedupHolidays = deduplicateById(holidaysCheck.items ?? []);

  // Also deduplicate duplicate (slotId, date) attendance records cleanly
  const attendanceBySlotDate = new Map<string, AttendanceRecord>();
  let slotDateDupes = 0;
  for (const rec of dedupAttendanceById.items) {
    const key = `${rec.slotId}__${rec.date}`;
    if (attendanceBySlotDate.has(key)) {
      slotDateDupes += 1;
    }
    attendanceBySlotDate.set(key, rec);
  }
  const cleanAttendance = Array.from(attendanceBySlotDate.values());

  const duplicateIdsResolved =
    dedupProfiles.duplicatesRemoved +
    dedupSemesters.duplicatesRemoved +
    dedupSubjects.duplicatesRemoved +
    dedupSessions.duplicatesRemoved +
    dedupAttendanceById.duplicatesRemoved +
    slotDateDupes +
    dedupExceptions.duplicatesRemoved +
    dedupHolidays.duplicatesRemoved;

  const warnings: string[] = [];
  if (duplicateIdsResolved > 0) {
    warnings.push(
      `Detected and deduplicated ${duplicateIdsResolved} duplicate record(s) in the backup file.`,
    );
  }

  const rawSettings = isPlainObject(parsed.settings) ? parsed.settings : {};
  const settings: BackupAppSettings = {
    theme: rawSettings.theme === 'dark' ? 'dark' : 'light',
    defaultTargetPercentage:
      typeof rawSettings.defaultTargetPercentage === 'number' &&
      rawSettings.defaultTargetPercentage >= 50 &&
      rawSettings.defaultTargetPercentage <= 95
        ? rawSettings.defaultTargetPercentage
        : (dedupProfiles.items[0]?.defaultTargetPercentage ?? DEFAULT_ATTENDANCE_TARGET),
    splitTheoryPractical:
      typeof rawSettings.splitTheoryPractical === 'boolean'
        ? rawSettings.splitTheoryPractical
        : true,
    morningReminders:
      typeof rawSettings.morningReminders === 'boolean' ? rawSettings.morningReminders : true,
    lowAttendanceAlerts:
      typeof rawSettings.lowAttendanceAlerts === 'boolean' ? rawSettings.lowAttendanceAlerts : true,
  };

  const payload: AttendanceBackupPayload = {
    format: BACKUP_FORMAT_IDENTIFIER,
    backupSchemaVersion: schemaVersion,
    databaseSchemaVersion:
      typeof parsed.databaseSchemaVersion === 'number'
        ? parsed.databaseSchemaVersion
        : DATABASE_SCHEMA_VERSION,
    createdAt: parsed.createdAt,
    data: {
      studentProfile: dedupProfiles.items[0] ?? null,
      profiles: dedupProfiles.items,
      semesters: dedupSemesters.items,
      subjects: dedupSubjects.items,
      timetableSessions: dedupSessions.items,
      attendanceRecords: cleanAttendance,
      timetableExceptions: dedupExceptions.items,
      holidays: dedupHolidays.items,
    },
    settings,
  };

  return {
    isValid: true,
    payload,
    summary: buildSummaryFromPayload(payload, duplicateIdsResolved, warnings),
  };
}

/**
 * Restores a validated backup into IndexedDB inside a single atomic Dexie rw transaction.
 * If any write fails, Dexie automatically rolls back all mutations so existing data is never corrupted.
 */
export async function restoreAttendanceBackup(
  payload: AttendanceBackupPayload,
  options: {
    mode?: RestoreMode;
    confirmed: boolean;
  },
): Promise<RestoreBackupResult> {
  if (!options.confirmed) {
    throw new Error('Explicit user confirmation is required before restoring a backup.');
  }

  const mode: RestoreMode = options.mode ?? 'replace';
  await ensureDatabaseInitialized();

  const validation = validateAndParseBackupJson(JSON.stringify(payload));
  if (!validation.isValid || !validation.payload || !validation.summary) {
    throw new Error(validation.error ?? 'Backup payload failed integrity validation.');
  }

  const safeData = validation.payload.data;

  await db.transaction(
    'rw',
    [
      db.profiles,
      db.semesters,
      db.subjects,
      db.timetableSlots,
      db.attendanceRecords,
      db.timetableExceptions,
      db.holidays,
    ],
    async () => {
      if (mode === 'replace') {
        await Promise.all([
          db.profiles.clear(),
          db.semesters.clear(),
          db.subjects.clear(),
          db.timetableSlots.clear(),
          db.attendanceRecords.clear(),
          db.timetableExceptions.clear(),
          db.holidays.clear(),
        ]);

        if (safeData.profiles.length > 0) await db.profiles.bulkPut(safeData.profiles);
        if (safeData.semesters.length > 0) await db.semesters.bulkPut(safeData.semesters);
        if (safeData.subjects.length > 0) await db.subjects.bulkPut(safeData.subjects);
        if (safeData.timetableSessions.length > 0) {
          await db.timetableSlots.bulkPut(safeData.timetableSessions);
        }
        if (safeData.attendanceRecords.length > 0) {
          await db.attendanceRecords.bulkPut(safeData.attendanceRecords);
        }
        if (safeData.timetableExceptions.length > 0) {
          await db.timetableExceptions.bulkPut(safeData.timetableExceptions);
        }
        if (safeData.holidays.length > 0) await db.holidays.bulkPut(safeData.holidays);
      } else {
        // Merge safely: resolve duplicate IDs & duplicate (slotId + date) attendance records without corrupting existing data
        if (safeData.profiles.length > 0) await db.profiles.bulkPut(safeData.profiles);
        if (safeData.semesters.length > 0) await db.semesters.bulkPut(safeData.semesters);
        if (safeData.subjects.length > 0) await db.subjects.bulkPut(safeData.subjects);
        if (safeData.timetableSessions.length > 0) {
          await db.timetableSlots.bulkPut(safeData.timetableSessions);
        }

        if (safeData.attendanceRecords.length > 0) {
          const existingRecords = await db.attendanceRecords.toArray();
          const existingBySlotDate = new Map(
            existingRecords.map((rec) => [`${rec.slotId}__${rec.date}`, rec]),
          );
          const mergedAttendance = safeData.attendanceRecords.map((incoming) => {
            const match = existingBySlotDate.get(`${incoming.slotId}__${incoming.date}`);
            return match ? { ...incoming, id: match.id } : incoming;
          });
          await db.attendanceRecords.bulkPut(mergedAttendance);
        }

        if (safeData.timetableExceptions.length > 0) {
          await db.timetableExceptions.bulkPut(safeData.timetableExceptions);
        }
        if (safeData.holidays.length > 0) await db.holidays.bulkPut(safeData.holidays);
      }
    },
  );

  // Only apply app preferences after the Dexie transaction commits cleanly
  const appliedSettings = saveAppPreferences(validation.payload.settings);

  return {
    mode,
    restoredAt: new Date().toISOString(),
    counts: {
      profiles: safeData.profiles.length,
      semesters: safeData.semesters.length,
      subjects: safeData.subjects.length,
      timetableSessions: safeData.timetableSessions.length,
      attendanceRecords: safeData.attendanceRecords.length,
      timetableExceptions: safeData.timetableExceptions.length,
      holidays: safeData.holidays.length,
    },
    duplicateIdsResolved: validation.summary.duplicateIdsResolved,
    appliedSettings,
  };
}
