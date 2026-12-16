import { deleteField, FieldValue, serverTimestamp } from 'firebase/firestore';
import { describe, expect, it, vi } from 'vitest';

import {
  CloudPayloadValidationError,
  computeDeltaCursorISO,
  normalizeCloudDocPayload,
  stripUndefinedFields,
  validateNormalizedCloudPayload,
} from '@/services/firestoreSyncService';
import {
  classifyFirestoreSyncError,
  isValidationSyncErrorMessage,
} from '@/services/syncEngine';

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async () => null),
    setItem: vi.fn(async () => undefined),
    removeItem: vi.fn(async () => undefined),
  },
}));

vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
}));

vi.mock('@/config/firebase', () => ({
  getFirebaseAuth: vi.fn(() => null),
  getFirebaseFirestore: vi.fn(() => null),
}));

describe('firestoreSyncService payload normalization & delta cursor hardening', () => {
  it('strips undefined deeply while preserving FieldValue sentinels (deleteField, serverTimestamp)', () => {
    const delSentinel = deleteField();
    const tsSentinel = serverTimestamp();
    const cleaned = stripUndefinedFields({
      a: 1,
      b: undefined,
      nested: { keep: 'ok', drop: undefined },
      deletedAt: delSentinel,
      cloudSyncedAt: tsSentinel,
    });

    expect(cleaned).not.toHaveProperty('b');
    expect(cleaned.nested).toEqual({ keep: 'ok' });
    expect(cleaned.deletedAt).toBe(delSentinel);
    expect(cleaned.cloudSyncedAt).toBe(tsSentinel);
    expect(cleaned.deletedAt).toBeInstanceOf(FieldValue);
    expect(cleaned.cloudSyncedAt).toBeInstanceOf(FieldValue);
  });

  it('clamps oversized strings and fixes malformed semester/subject/attendance fields to match firestore.rules', () => {
    const profilePayload = normalizeCloudDocPayload({
      collection: 'profile',
      docId: 'profile',
      userId: 'uid-1',
      deviceId: 'd'.repeat(200),
      rawPayload: {
        studentName: 'S'.repeat(200),
        collegeName: 'C'.repeat(300),
        department: 'D'.repeat(200),
        semester: 'Semester 5',
        division: 'P',
        batch: 'P1',
        academicYear: '2026-27',
        defaultTargetPercentage: 150,
        onboardingCompleted: true,
        updatedAt: '2026-12-14T10:00:00.000Z',
        extraBadField: 'should-be-stripped',
      },
    });

    expect((profilePayload.studentName as string).length).toBeLessThanOrEqual(120);
    expect((profilePayload.collegeName as string).length).toBeLessThanOrEqual(180);
    expect((profilePayload.department as string).length).toBeLessThanOrEqual(120);
    expect((profilePayload.deviceId as string).length).toBeLessThanOrEqual(128);
    expect(profilePayload.defaultTargetPercentage).toBe(100);
    expect(profilePayload).not.toHaveProperty('extraBadField');
    expect(profilePayload.cloudSyncedAt).toBeInstanceOf(FieldValue);

    const semesterPayload = normalizeCloudDocPayload({
      collection: 'semesters',
      docId: 'sem-5',
      userId: 'uid-1',
      deviceId: 'dev-1',
      rawPayload: {
        id: 'sem-5',
        name: '',
        startDate: 'invalid-date',
        endDate: '2026/12/31',
        isActive: true,
        updatedAt: '2026-12-14T10:00:00.000Z',
      },
    });

    expect(semesterPayload.name).toBe('Semester');
    expect(semesterPayload.startDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(semesterPayload.endDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const subjectPayload = normalizeCloudDocPayload({
      collection: 'subjects',
      docId: 'sub-1',
      userId: 'uid-1',
      deviceId: 'dev-1',
      rawPayload: {
        id: 'sub-1',
        semesterId: 'sem-5',
        code: 'C'.repeat(80),
        name: 'Operating Systems',
        color: '',
        credits: 99,
        targetPercentage: -10,
      },
    });

    expect((subjectPayload.code as string).length).toBeLessThanOrEqual(48);
    expect(subjectPayload.color).toBe('#285900');
    expect(subjectPayload.credits).toBe(50);
    expect(subjectPayload.targetPercentage).toBe(0);

    const attPayload = normalizeCloudDocPayload({
      collection: 'attendanceRecords',
      docId: '2026-12-14__slot-1',
      userId: 'uid-1',
      deviceId: 'dev-1',
      rawPayload: {
        id: 'att_1',
        semesterId: 'sem-5',
        subjectId: 'sub-1',
        slotId: 'slot-1',
        date: '2026-12-14',
        status: 'PRESENT',
        notes: 'N'.repeat(700),
        startTime: 'bad',
        updatedAt: '2026-12-14T10:00:00.000Z',
      },
    });

    expect((attPayload.notes as string).length).toBeLessThanOrEqual(500);
    expect(attPayload).not.toHaveProperty('startTime');
    expect(attPayload.deletedAt).toBeInstanceOf(FieldValue);
  });

  it('preserves activity slotType and timetable version metadata for cloud sync', () => {
    const versionedSlotPayload = normalizeCloudDocPayload({
      collection: 'timetableSlots',
      docId: 'slot-v2-act',
      userId: 'uid-1',
      deviceId: 'dev-1',
      rawPayload: {
        id: 'slot-v2-act',
        semesterId: 'sem-5',
        subjectId: 'sub-act',
        dayOfWeek: 1,
        startTime: '14:00',
        endTime: '15:00',
        division: 'P',
        batch: 'P1/P2',
        slotType: 'activity',
        isVerified: true,
        effectiveFrom: '2026-09-14',
        effectiveTo: '2026-12-31',
        timetableVersion: 2,
        updatedAt: '2026-09-14T10:00:00.000Z',
      },
    });

    expect(versionedSlotPayload.slotType).toBe('activity');
    expect(versionedSlotPayload.batch).toBe('P1/P2');
    expect(versionedSlotPayload.effectiveFrom).toBe('2026-09-14');
    expect(versionedSlotPayload.effectiveTo).toBe('2026-12-31');
    expect(versionedSlotPayload.timetableVersion).toBe(2);

    const invalidDateSlotPayload = normalizeCloudDocPayload({
      collection: 'timetableSlots',
      docId: 'slot-bad-dates',
      userId: 'uid-1',
      deviceId: 'dev-1',
      rawPayload: {
        id: 'slot-bad-dates',
        semesterId: 'sem-5',
        subjectId: 'sub-1',
        dayOfWeek: 2,
        startTime: '09:00',
        endTime: '10:00',
        effectiveFrom: 'bad-date',
        effectiveTo: '',
        timetableVersion: 0,
        updatedAt: '2026-09-14T10:00:00.000Z',
      },
    });

    expect(invalidDateSlotPayload).not.toHaveProperty('effectiveFrom');
    expect(invalidDateSlotPayload).not.toHaveProperty('effectiveTo');
    expect(invalidDateSlotPayload).not.toHaveProperty('timetableVersion');
  });

  it('omits deletedAt when forCleanSet is true and aligns attendance recordKey date/slotId', () => {
    const cleanProfile = normalizeCloudDocPayload({
      collection: 'profile',
      docId: 'profile',
      userId: 'uid-1',
      deviceId: 'dev-1',
      forCleanSet: true,
      rawPayload: {
        id: 'profile-1',
        studentName: 'Test',
        collegeName: 'LDRP',
        department: 'CE',
        semester: 'Semester 4',
        division: 'F',
        batch: 'F1',
        academicYear: '2026-27',
        defaultTargetPercentage: 75,
        onboardingCompleted: true,
        updatedAt: '2026-12-15T10:00:00.000Z',
      },
    });
    expect(cleanProfile).not.toHaveProperty('deletedAt');
    expect(cleanProfile.ownerUid).toBe('uid-1');

    const cleanAtt = normalizeCloudDocPayload({
      collection: 'attendanceRecords',
      docId: '2026-12-14__slot-f1',
      userId: 'uid-1',
      deviceId: 'dev-1',
      forCleanSet: true,
      rawPayload: {
        id: 'att_old',
        semesterId: 'sem-4',
        subjectId: 'sub-1',
        slotId: 'mismatched-slot',
        date: '2026-12-10',
        status: 'PRESENT',
        updatedAt: '2026-12-14T10:00:00.000Z',
      },
    });
    expect(cleanAtt).not.toHaveProperty('deletedAt');
    expect(cleanAtt.date).toBe('2026-12-14');
    expect(cleanAtt.slotId).toBe('slot-f1');
  });

  it('applies a 5-minute lookback window to incremental sync cursors to absorb device clock skew', () => {
    expect(computeDeltaCursorISO(null)).toBeNull();
    expect(computeDeltaCursorISO('not-a-timestamp')).toBeNull();
    expect(computeDeltaCursorISO('2026-12-14T10:05:00.000Z')).toBe(
      '2026-12-14T10:00:00.000Z',
    );
  });

  it('strips deleteField() and null deletedAt when forCleanSet is true so clean set() never fails with invalid-argument', () => {
    const cleanFromSentinel = normalizeCloudDocPayload({
      collection: 'attendanceRecords',
      docId: '2026-12-15__slot-mxngms4i-t80mz',
      userId: 'uid-1',
      deviceId: 'dev-1',
      forCleanSet: true,
      rawPayload: {
        id: 'att_1',
        semesterId: 'sem-4',
        subjectId: 'sub-1',
        slotId: 'slot-mxngms4i-t80mz',
        date: '2026-12-15',
        status: 'PRESENT',
        deletedAt: deleteField(),
        updatedAt: '2026-12-15T10:00:00.000Z',
      },
    });
    expect(cleanFromSentinel).not.toHaveProperty('deletedAt');
    expect(() =>
      validateNormalizedCloudPayload({
        collection: 'attendanceRecords',
        docId: '2026-12-15__slot-mxngms4i-t80mz',
        userId: 'uid-1',
        payload: cleanFromSentinel,
        forCleanSet: true,
      }),
    ).not.toThrow();

    const cleanFromNull = normalizeCloudDocPayload({
      collection: 'attendanceRecords',
      docId: '2026-12-15__slot-mxngms4i-t80mz',
      userId: 'uid-1',
      deviceId: 'dev-1',
      forCleanSet: true,
      rawPayload: {
        id: 'att_1',
        semesterId: 'sem-4',
        subjectId: 'sub-1',
        slotId: 'slot-mxngms4i-t80mz',
        date: '2026-12-15',
        status: 'PRESENT',
        deletedAt: null,
        updatedAt: '2026-12-15T10:00:00.000Z',
      },
    });
    expect(cleanFromNull).not.toHaveProperty('deletedAt');
  });

  it('validates normalized payloads and rejects invalid required fields, NaN, undefined, and clean-set deleteField()', () => {
    expect(() =>
      validateNormalizedCloudPayload({
        collection: 'attendanceRecords',
        docId: '2026-12-15__slot-1',
        userId: 'uid-1',
        payload: {
          ownerUid: 'uid-1',
          deviceId: 'dev-1',
          revision: 1,
          baseRevision: 0,
          date: '2026-12-15',
          slotId: 'slot-1',
          status: 'PRESENT',
          createdAt: '2026-12-15T10:00:00.000Z',
          updatedAt: '2026-12-15T10:00:00.000Z',
          deletedAt: deleteField(),
        },
        forCleanSet: true,
      }),
    ).toThrow(CloudPayloadValidationError);

    expect(() =>
      validateNormalizedCloudPayload({
        collection: 'attendanceRecords',
        docId: '2026-12-15__slot-1',
        userId: 'uid-1',
        payload: {
          ownerUid: 'uid-1',
          deviceId: 'dev-1',
          revision: Number.NaN,
          baseRevision: 0,
          date: '2026-12-15',
          slotId: 'slot-1',
          status: 'PRESENT',
          createdAt: '2026-12-15T10:00:00.000Z',
          updatedAt: '2026-12-15T10:00:00.000Z',
        },
        forCleanSet: true,
      }),
    ).toThrow(CloudPayloadValidationError);
  });

  it('classifies invalid-argument distinctly as permanent validation failure with field hint', () => {
    const err = new CloudPayloadValidationError(
      'attendanceRecords',
      '2026-12-15__slot-1',
      'deletedAt',
      'deleteField() sentinel cannot be used in a clean set() write without merge',
    );
    const classified = classifyFirestoreSyncError(err);
    expect(classified.kind).toBe('permanent');
    expect(classified.message).toContain('invalid-argument');
    expect(classified.message).toContain('deletedAt');
    expect(isValidationSyncErrorMessage(classified.message)).toBe(true);
    expect(
      isValidationSyncErrorMessage(
        'Cloud rejected write (permission-denied). Check your sign-in session.',
      ),
    ).toBe(false);
  });
});
