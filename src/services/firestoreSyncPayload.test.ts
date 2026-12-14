import { deleteField, FieldValue, serverTimestamp } from 'firebase/firestore';
import { describe, expect, it, vi } from 'vitest';

import {
  computeDeltaCursorISO,
  normalizeCloudDocPayload,
  stripUndefinedFields,
} from '@/services/firestoreSyncService';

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

  it('applies a 5-minute lookback window to incremental sync cursors to absorb device clock skew', () => {
    expect(computeDeltaCursorISO(null)).toBeNull();
    expect(computeDeltaCursorISO('not-a-timestamp')).toBeNull();
    expect(computeDeltaCursorISO('2026-12-14T10:05:00.000Z')).toBe(
      '2026-12-14T10:00:00.000Z',
    );
  });
});
