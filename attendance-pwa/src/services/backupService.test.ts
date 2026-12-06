import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { db } from '@/database';
import type {
  AcademicHoliday,
  AttendanceRecord,
  Semester,
  StudentProfile,
  Subject,
  TimetableException,
  TimetableSlot,
} from '@/types';

import {
  BACKUP_FORMAT_IDENTIFIER,
  BACKUP_SCHEMA_VERSION,
  createAttendanceBackup,
  restoreAttendanceBackup,
  saveAppPreferences,
  validateAndParseBackupJson,
} from './backupService';

const SAMPLE_PROFILE: StudentProfile = {
  id: 'student-primary',
  studentName: 'Aarav Mehta',
  collegeName: 'NIT Campus',
  department: 'Computer Engineering',
  semester: 'Semester 5',
  division: 'A',
  batch: 'B1',
  academicYear: '2026-27',
  defaultTargetPercentage: 80,
  onboardingCompleted: true,
  createdAt: '2026-08-01T09:00:00.000Z',
  updatedAt: '2026-08-01T09:00:00.000Z',
};

const SAMPLE_SEMESTER: Semester = {
  id: 'sem-5',
  name: 'Semester 5 (2026-27)',
  startDate: '2026-08-01',
  endDate: '2026-12-20',
  isActive: true,
  createdAt: '2026-08-01T09:00:00.000Z',
  updatedAt: '2026-08-01T09:00:00.000Z',
};

const SAMPLE_SUBJECTS: Subject[] = [
  {
    id: 'sub-os',
    semesterId: 'sem-5',
    code: 'CS301',
    name: 'Operating Systems',
    color: '#102442',
    targetPercentage: 80,
    createdAt: '2026-08-01T09:00:00.000Z',
    updatedAt: '2026-08-01T09:00:00.000Z',
  },
  {
    id: 'sub-dbms',
    semesterId: 'sem-5',
    code: 'CS302',
    name: 'Database Systems',
    color: '#ffb900',
    targetPercentage: 80,
    createdAt: '2026-08-01T09:00:00.000Z',
    updatedAt: '2026-08-01T09:00:00.000Z',
  },
];

const SAMPLE_SLOTS: TimetableSlot[] = [
  {
    id: 'slot-os-mon',
    semesterId: 'sem-5',
    subjectId: 'sub-os',
    dayOfWeek: 1,
    startTime: '09:00',
    endTime: '10:00',
    slotType: 'lecture',
    division: 'A',
    room: 'LH-101',
    isVerified: true,
    createdAt: '2026-08-01T09:00:00.000Z',
    updatedAt: '2026-08-01T09:00:00.000Z',
  },
  {
    id: 'slot-os-lab',
    semesterId: 'sem-5',
    subjectId: 'sub-os',
    dayOfWeek: 3,
    startTime: '14:00',
    endTime: '16:00',
    slotType: 'lab',
    division: 'A',
    batch: 'B1',
    room: 'Lab-2',
    isVerified: true,
    createdAt: '2026-08-01T09:00:00.000Z',
    updatedAt: '2026-08-01T09:00:00.000Z',
  },
];

const SAMPLE_RECORDS: AttendanceRecord[] = [
  {
    id: 'att-1',
    semesterId: 'sem-5',
    subjectId: 'sub-os',
    subjectCode: 'CS301',
    subjectName: 'Operating Systems',
    slotId: 'slot-os-mon',
    slotType: 'lecture',
    date: '2026-12-07',
    status: 'PRESENT',
    markedAt: '2026-12-07T09:05:00.000Z',
    updatedAt: '2026-12-07T09:05:00.000Z',
  },
  {
    id: 'att-2',
    semesterId: 'sem-5',
    subjectId: 'sub-os',
    subjectCode: 'CS301',
    subjectName: 'Operating Systems',
    slotId: 'slot-os-lab',
    slotType: 'lab',
    date: '2026-12-09',
    status: 'ABSENT',
    markedAt: '2026-12-09T14:05:00.000Z',
    updatedAt: '2026-12-09T14:05:00.000Z',
  },
];

const SAMPLE_EXCEPTIONS: TimetableException[] = [
  {
    id: 'exc-1',
    semesterId: 'sem-5',
    date: '2026-12-08',
    slotId: 'slot-os-mon',
    type: 'cancelled',
    reason: 'Faculty conference',
    createdAt: '2026-12-05T10:00:00.000Z',
    updatedAt: '2026-12-05T10:00:00.000Z',
  },
];

const SAMPLE_HOLIDAYS: AcademicHoliday[] = [
  {
    id: 'hol-1',
    semesterId: 'sem-5',
    date: '2026-12-25',
    title: 'Winter Break',
    createdAt: '2026-08-01T09:00:00.000Z',
  },
];

const [SUBJECT_OS] = SAMPLE_SUBJECTS;
const [RECORD_1] = SAMPLE_RECORDS;

async function clearAllDatabaseTables(): Promise<void> {
  await Promise.all([
    db.profiles.clear(),
    db.semesters.clear(),
    db.subjects.clear(),
    db.timetableSlots.clear(),
    db.attendanceRecords.clear(),
    db.timetableExceptions.clear(),
    db.holidays.clear(),
    db.aiImportJobs.clear(),
  ]);
}

describe('backupService (JSON Export & Safe Atomic Restore)', () => {
  beforeEach(async () => {
    await db.open();
    await clearAllDatabaseTables();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('exports a complete JSON backup containing profile, subjects, sessions, records, exceptions, settings, schema version, and creation date', async () => {
    await db.profiles.put(SAMPLE_PROFILE);
    await db.semesters.put(SAMPLE_SEMESTER);
    await db.subjects.bulkPut(SAMPLE_SUBJECTS);
    await db.timetableSlots.bulkPut(SAMPLE_SLOTS);
    await db.attendanceRecords.bulkPut(SAMPLE_RECORDS);
    await db.timetableExceptions.bulkPut(SAMPLE_EXCEPTIONS);
    await db.holidays.bulkPut(SAMPLE_HOLIDAYS);

    const storageMap = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => storageMap.get(key) ?? null,
        setItem: (key: string, val: string) => storageMap.set(key, val),
      },
    });
    saveAppPreferences({
      theme: 'dark',
      splitTheoryPractical: true,
      morningReminders: false,
      lowAttendanceAlerts: true,
    });

    const exported = await createAttendanceBackup();
    expect(exported.filename).toMatch(/^attendanceos-backup-v1-\d{4}-\d{2}-\d{2}\.json$/);
    expect(exported.payload.format).toBe(BACKUP_FORMAT_IDENTIFIER);
    expect(exported.payload.backupSchemaVersion).toBe(BACKUP_SCHEMA_VERSION);
    expect(Number.isNaN(Date.parse(exported.payload.createdAt))).toBe(false);
    expect(exported.payload.data.studentProfile?.studentName).toBe('Aarav Mehta');
    expect(exported.payload.data.subjects).toHaveLength(2);
    expect(exported.payload.data.timetableSessions).toHaveLength(2);
    expect(exported.payload.data.attendanceRecords).toHaveLength(2);
    expect(exported.payload.data.timetableExceptions).toHaveLength(1);
    expect(exported.payload.data.holidays).toHaveLength(1);
    expect(exported.payload.settings).toMatchObject({
      theme: 'dark',
      defaultTargetPercentage: 80,
      morningReminders: false,
    });

    const roundTrip = validateAndParseBackupJson(exported.json);
    expect(roundTrip.isValid).toBe(true);
    expect(roundTrip.summary?.subjectsCount).toBe(2);
    expect(roundTrip.summary?.attendanceRecordsCount).toBe(2);
  });

  it('rejects malformed JSON, unsupported schema versions, incomplete backups, and invalid record shapes', () => {
    expect(validateAndParseBackupJson('not json {').isValid).toBe(false);
    expect(validateAndParseBackupJson('[]').isValid).toBe(false);

    const wrongFormat = JSON.stringify({ format: 'other-app', backupSchemaVersion: 1 });
    expect(validateAndParseBackupJson(wrongFormat).error).toContain('Unrecognized backup');

    const unsupportedSchema = JSON.stringify({
      format: BACKUP_FORMAT_IDENTIFIER,
      backupSchemaVersion: 99,
      createdAt: '2026-12-06T00:00:00.000Z',
      data: {},
    });
    expect(validateAndParseBackupJson(unsupportedSchema).error).toContain(
      'Unsupported backup schema version',
    );

    const incomplete = JSON.stringify({
      format: BACKUP_FORMAT_IDENTIFIER,
      backupSchemaVersion: 1,
      createdAt: '2026-12-06T00:00:00.000Z',
      data: {
        profiles: [SAMPLE_PROFILE],
        // missing subjects, timetableSessions, attendanceRecords, timetableExceptions
      },
    });
    expect(validateAndParseBackupJson(incomplete).error).toContain('Incomplete backup file');

    const badStatus = JSON.stringify({
      format: BACKUP_FORMAT_IDENTIFIER,
      backupSchemaVersion: 1,
      createdAt: '2026-12-06T00:00:00.000Z',
      data: {
        profiles: [SAMPLE_PROFILE],
        subjects: SAMPLE_SUBJECTS,
        timetableSessions: SAMPLE_SLOTS,
        attendanceRecords: [{ ...SAMPLE_RECORDS[0], status: 'EXCUSED' }],
        timetableExceptions: SAMPLE_EXCEPTIONS,
      },
    });
    expect(validateAndParseBackupJson(badStatus).error).toContain('Invalid attendance record');
  });

  it('deduplicates duplicate IDs and duplicate (slotId, date) attendance entries safely', () => {
    const jsonWithDuplicates = JSON.stringify({
      format: BACKUP_FORMAT_IDENTIFIER,
      backupSchemaVersion: 1,
      createdAt: '2026-12-06T12:00:00.000Z',
      data: {
        profiles: [SAMPLE_PROFILE],
        semesters: [SAMPLE_SEMESTER],
        subjects: [SAMPLE_SUBJECTS[0], SAMPLE_SUBJECTS[0], SAMPLE_SUBJECTS[1]],
        timetableSessions: [SAMPLE_SLOTS[0], SAMPLE_SLOTS[0]],
        attendanceRecords: [
          SAMPLE_RECORDS[0],
          { ...SAMPLE_RECORDS[0], id: 'att-duplicate-slot-date', status: 'ABSENT' },
        ],
        timetableExceptions: [],
        holidays: [],
      },
    });

    const parsed = validateAndParseBackupJson(jsonWithDuplicates);
    expect(parsed.isValid).toBe(true);
    expect(parsed.summary?.duplicateIdsResolved).toBe(3);
    expect(parsed.payload?.data.subjects).toHaveLength(2);
    expect(parsed.payload?.data.timetableSessions).toHaveLength(1);
    expect(parsed.payload?.data.attendanceRecords).toHaveLength(1);
    expect(parsed.payload?.data.attendanceRecords[0]?.status).toBe('ABSENT');
  });

  it('prevents restore without explicit confirmation and restores complete dataset in replace & merge modes', async () => {
    // Seed existing data
    await db.profiles.put({
      ...SAMPLE_PROFILE,
      id: 'existing-student',
      studentName: 'Old Student',
    });
    await db.subjects.put({
      ...SUBJECT_OS!,
      id: 'existing-sub',
      code: 'CS999',
      name: 'Legacy Course',
    });

    const payload = {
      format: BACKUP_FORMAT_IDENTIFIER,
      backupSchemaVersion: BACKUP_SCHEMA_VERSION,
      databaseSchemaVersion: 3,
      createdAt: '2026-12-06T12:00:00.000Z',
      data: {
        studentProfile: SAMPLE_PROFILE,
        profiles: [SAMPLE_PROFILE],
        semesters: [SAMPLE_SEMESTER],
        subjects: SAMPLE_SUBJECTS,
        timetableSessions: SAMPLE_SLOTS,
        attendanceRecords: SAMPLE_RECORDS,
        timetableExceptions: SAMPLE_EXCEPTIONS,
        holidays: SAMPLE_HOLIDAYS,
      },
      settings: {
        theme: 'light' as const,
        defaultTargetPercentage: 80,
        splitTheoryPractical: true,
        morningReminders: true,
        lowAttendanceAlerts: false,
      },
    };

    // Guard against accidental unconfirmed overwrite
    await expect(
      restoreAttendanceBackup(payload, { mode: 'replace', confirmed: false }),
    ).rejects.toThrow('Explicit user confirmation is required');
    expect((await db.subjects.toArray()).map((s) => s.code)).toEqual(['CS999']);

    // Merge mode keeps existing-sub AND adds backup subjects cleanly
    const mergeResult = await restoreAttendanceBackup(payload, { mode: 'merge', confirmed: true });
    expect(mergeResult.mode).toBe('merge');
    expect(await db.subjects.count()).toBe(3);

    // Replace mode cleans existing-sub and restores exact backup dataset
    const replaceResult = await restoreAttendanceBackup(payload, {
      mode: 'replace',
      confirmed: true,
    });
    expect(replaceResult.mode).toBe('replace');
    expect(replaceResult.counts.profiles).toBe(1);
    expect(replaceResult.counts.subjects).toBe(2);
    expect(replaceResult.counts.timetableSessions).toBe(2);
    expect(replaceResult.counts.attendanceRecords).toBe(2);
    expect(replaceResult.counts.timetableExceptions).toBe(1);
    expect((await db.profiles.toArray())[0]?.studentName).toBe('Aarav Mehta');
  });

  it('rolls back Dexie transaction safely without corrupting existing data if restore fails mid-write', async () => {
    await db.profiles.put(SAMPLE_PROFILE);
    await db.subjects.put(SUBJECT_OS!);
    await db.attendanceRecords.put(RECORD_1!);

    const incomingBackup = {
      format: BACKUP_FORMAT_IDENTIFIER,
      backupSchemaVersion: BACKUP_SCHEMA_VERSION,
      databaseSchemaVersion: 3,
      createdAt: '2026-12-06T12:00:00.000Z',
      data: {
        studentProfile: { ...SAMPLE_PROFILE, studentName: 'Should Rollback' },
        profiles: [{ ...SAMPLE_PROFILE, studentName: 'Should Rollback' }],
        semesters: [SAMPLE_SEMESTER],
        subjects: SAMPLE_SUBJECTS,
        timetableSessions: SAMPLE_SLOTS,
        attendanceRecords: SAMPLE_RECORDS,
        timetableExceptions: SAMPLE_EXCEPTIONS,
        holidays: SAMPLE_HOLIDAYS,
      },
      settings: {
        theme: 'light' as const,
        defaultTargetPercentage: 80,
        splitTheoryPractical: true,
        morningReminders: true,
        lowAttendanceAlerts: true,
      },
    };

    vi.spyOn(db.timetableExceptions, 'bulkPut').mockRejectedValueOnce(
      new Error('Simulated IndexedDB quota error'),
    );

    await expect(
      restoreAttendanceBackup(incomingBackup, { mode: 'replace', confirmed: true }),
    ).rejects.toThrow('Simulated IndexedDB quota error');

    // Existing data MUST remain 100% intact after transaction rollback!
    const profilesAfter = await db.profiles.toArray();
    const subjectsAfter = await db.subjects.toArray();
    const recordsAfter = await db.attendanceRecords.toArray();
    expect(profilesAfter).toHaveLength(1);
    expect(profilesAfter[0]?.studentName).toBe('Aarav Mehta');
    expect(subjectsAfter).toHaveLength(1);
    expect(subjectsAfter[0]?.code).toBe('CS301');
    expect(recordsAfter).toHaveLength(1);
  });
});
