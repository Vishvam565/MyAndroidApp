import AsyncStorage from '@react-native-async-storage/async-storage';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  claimLocalDataForUser,
  clearOwnerLocalData,
  computeSyncCounters,
  EMPTY_APP_STATE,
  LOCAL_OWNER_UID,
  loadLocalState,
  loadOutboxItems,
  requeueFailedOutboxItems,
  replaceMergedLocalState,
  saveLocalState,
  upsertOutboxFailures,
} from '@/services/localDb';
import { buildBackupPayload, parseBackupJson } from '@/services/storage';
import type { AppPersistedState } from '@/types/domain';
import { getStartupRedirect } from '@/utils/startupFlow';

const mockStore = vi.hoisted(() => new Map<string, string>());

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async (key: string) => mockStore.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: string) => {
      mockStore.set(key, value);
    }),
    removeItem: vi.fn(async (key: string) => {
      mockStore.delete(key);
    }),
  },
}));

describe('localDb caching, corruption guard, and backup serialization', () => {
  beforeEach(async () => {
    mockStore.clear();
    vi.clearAllMocks();
    await clearOwnerLocalData('uid-cache-test');
    await clearOwnerLocalData('uid-corrupt-test');
  });

  it('serves repeated reads from memory cache and invalidates properly on clear/save', async () => {
    const uid = 'uid-cache-test';
    await saveLocalState(uid, EMPTY_APP_STATE, {
      ...EMPTY_APP_STATE,
      semesters: [
        {
          id: 'sem-1',
          name: 'Sem 1',
          startDate: '2026-01-01',
          endDate: '2026-06-30',
          isActive: true,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    });

    vi.clearAllMocks();
    const first = await loadLocalState(uid);
    const second = await loadLocalState(uid);
    expect(first.semesters).toHaveLength(1);
    expect(second.semesters).toHaveLength(1);
    expect(AsyncStorage.getItem).not.toHaveBeenCalled();

    await replaceMergedLocalState(uid, EMPTY_APP_STATE);
    const afterReplace = await loadLocalState(uid);
    expect(afterReplace.semesters).toHaveLength(0);

    await clearOwnerLocalData(uid);
    vi.clearAllMocks();
    const afterClear = await loadLocalState(uid);
    expect(afterClear.semesters).toHaveLength(0);
    expect(AsyncStorage.getItem).toHaveBeenCalled();
  });

  it('throws on corrupted persisted JSON instead of silently overwriting with empty state', async () => {
    const uid = 'uid-corrupt-test';
    mockStore.set(`@attendai_cache_v2:${uid}`, '{not-valid-json');
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await expect(loadLocalState(uid)).rejects.toThrow(/corrupted/i);
    warnSpy.mockRestore();
  });

  it('round-trips JSON backups cleanly and rejects invalid backup payloads', () => {
    const sampleState: AppPersistedState = {
      ...EMPTY_APP_STATE,
      profile: {
        id: 'profile',
        studentName: 'Vishvam',
        collegeName: 'LDRP',
        department: 'CE',
        semester: 'Semester 5',
        division: 'P',
        batch: 'P1',
        academicYear: '2026-27',
        defaultTargetPercentage: 75,
        onboardingCompleted: true,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
    };

    const payload = buildBackupPayload(sampleState);
    const parsed = parseBackupJson(JSON.stringify(payload));
    expect(parsed.isValid).toBe(true);
    expect(parsed.state?.profile?.studentName).toBe('Vishvam');

    expect(parseBackupJson('{bad-json').isValid).toBe(false);
    expect(parseBackupJson(JSON.stringify({ format: 'wrong' })).isValid).toBe(false);
  });

  it('preserves createdAt and bumps revision monotonically on offline edits across collections, and tracks failed dirty writes in pending counters', async () => {
    const uid = 'uid-sync-counter-test';
    await clearOwnerLocalData(uid);

    const createdAt = '2026-12-01T08:00:00.000Z';
    const baseState: AppPersistedState = {
      ...EMPTY_APP_STATE,
      semesters: [
        {
          id: 'sem-5',
          name: 'Semester 5',
          startDate: '2026-07-01',
          endDate: '2026-12-31',
          isActive: true,
          createdAt,
          updatedAt: '2026-12-01T08:00:00.000Z',
          revision: 3,
        },
      ],
      holidays: [
        {
          id: 'hol-1',
          semesterId: 'sem-5',
          date: '2026-12-25',
          title: 'Holiday',
          createdAt,
          updatedAt: '2026-12-01T08:00:00.000Z',
          revision: 4,
        },
      ],
    };

    const saved1 = await saveLocalState(uid, EMPTY_APP_STATE, baseState, {
      queueOutbox: true,
    });
    expect(saved1.semesters[0]?.revision).toBe(3);
    expect(saved1.holidays[0]?.revision).toBe(4);

    // Simulate an update that accidentally tried to alter createdAt and send revision: 1
    const saved2 = await saveLocalState(
      uid,
      saved1,
      {
        ...saved1,
        holidays: [
          {
            ...saved1.holidays[0],
            title: 'Updated Holiday',
            createdAt: '2026-12-13T00:00:00.000Z',
            updatedAt: '2026-12-13T01:00:00.000Z',
            revision: 1,
          },
        ],
      },
      { queueOutbox: true },
    );

    expect(saved2.holidays[0]?.createdAt).toBe(createdAt);
    expect(saved2.holidays[0]?.revision).toBe(5);

    const outboxAfterSave = await loadOutboxItems(uid);
    const countersBeforeFailure = computeSyncCounters(outboxAfterSave, saved2);
    expect(countersBeforeFailure.pendingCount).toBeGreaterThan(0);

    // Record a failed reconciled dirty write that was not originally in the outbox
    await upsertOutboxFailures(
      uid,
      [
        {
          collection: 'exceptions',
          docId: 'exc-1',
          operation: 'upsert',
          payload: { id: 'exc-1', semesterId: 'sem-5', date: '2026-12-14', type: 'cancelled' },
          clientUpdatedAt: '2026-12-13T02:00:00.000Z',
          revision: 2,
        },
      ],
      {
        errorMessage: 'Cloud rejected write (permission-denied).',
        permanent: true,
        nextRetryAt: null,
      },
    );

    const outboxAfterFailure = await loadOutboxItems(uid);
    const countersWithFailure = computeSyncCounters(outboxAfterFailure, saved2);
    expect(countersWithFailure.failedPermanentCount).toBe(1);
    expect(countersWithFailure.pendingCount).toBe(outboxAfterFailure.length);

    await requeueFailedOutboxItems(uid);
    const requeued = await loadOutboxItems(uid);
    const failedEntry = requeued.find((i) => i.docId === 'exc-1');
    expect(failedEntry?.status).toBe('pending');
    expect(failedEntry?.attempts).toBe(0);

    await clearOwnerLocalData(uid);
  });

  it('claims offline local data into newly signed-in UID, queues cloud outbox uploads, and isolates other accounts', async () => {
    const uidA = 'uid-claim-account-a';
    const uidB = 'uid-claim-account-b';
    await clearOwnerLocalData(LOCAL_OWNER_UID);
    await clearOwnerLocalData(uidA);
    await clearOwnerLocalData(uidB);

    const ts = '2026-12-14T08:00:00.000Z';
    const offlineState: AppPersistedState = {
      ...EMPTY_APP_STATE,
      profile: {
        id: 'profile-1',
        studentName: 'Student One',
        collegeName: 'Test College',
        department: 'Computer Engineering',
        semester: 'Semester 5',
        division: 'P',
        batch: 'P1',
        academicYear: '2026-27',
        defaultTargetPercentage: 75,
        onboardingCompleted: true,
        createdAt: ts,
        updatedAt: ts,
      },
      semesters: [
        {
          id: 'sem-5',
          name: 'Semester 5',
          startDate: '2026-07-01',
          endDate: '2026-12-31',
          isActive: true,
          createdAt: ts,
          updatedAt: ts,
        },
      ],
      subjects: [
        {
          id: 'sub-1',
          semesterId: 'sem-5',
          code: 'CS501',
          name: 'Operating Systems',
          color: '#285900',
          createdAt: ts,
          updatedAt: ts,
        },
      ],
      slots: [
        {
          id: 'slot-1',
          semesterId: 'sem-5',
          subjectId: 'sub-1',
          dayOfWeek: 1,
          startTime: '09:00',
          endTime: '10:00',
          slotType: 'lecture',
          division: 'P',
          isVerified: true,
          createdAt: ts,
          updatedAt: ts,
        },
      ],
      attendanceRecords: [
        {
          id: 'att_2026-12-14_slot-1',
          semesterId: 'sem-5',
          subjectId: 'sub-1',
          slotId: 'slot-1',
          date: '2026-12-14',
          status: 'PRESENT',
          slotType: 'lecture',
          markedAt: ts,
          createdAt: ts,
          updatedAt: ts,
          revision: 1,
          baseRevision: 0,
          lastSyncedRev: 0,
          syncStatus: 'pending',
        },
      ],
    };

    await saveLocalState(LOCAL_OWNER_UID, EMPTY_APP_STATE, offlineState, {
      queueOutbox: false,
    });

    const claimed = await claimLocalDataForUser(uidA);
    expect(claimed).toBe(true);

    const userALoaded = await loadLocalState(uidA);
    expect(userALoaded.profile?.studentName).toBe('Student One');
    expect(userALoaded.attendanceRecords).toHaveLength(1);
    expect(userALoaded.attendanceRecords[0]?.status).toBe('PRESENT');

    const userAOutbox = await loadOutboxItems(uidA);
    const outboxCollections = new Set(userAOutbox.map((item) => item.collection));
    expect(outboxCollections.has('profile')).toBe(true);
    expect(outboxCollections.has('semesters')).toBe(true);
    expect(outboxCollections.has('subjects')).toBe(true);
    expect(outboxCollections.has('timetableSlots')).toBe(true);
    expect(outboxCollections.has('attendanceRecords')).toBe(true);

    // Local guest bucket is cleared after claiming so another user cannot inherit it.
    const guestAfterClaim = await loadLocalState(LOCAL_OWNER_UID);
    expect(guestAfterClaim.profile).toBeNull();
    expect(guestAfterClaim.attendanceRecords).toHaveLength(0);

    // Account B stays completely isolated.
    const userBLoaded = await loadLocalState(uidB);
    expect(userBLoaded.profile).toBeNull();
    expect(userBLoaded.attendanceRecords).toHaveLength(0);
    expect(await loadOutboxItems(uidB)).toEqual([]);

    await clearOwnerLocalData(uidA);
    await clearOwnerLocalData(uidB);
  });

  it('routes authenticated users with resolved onboarding state cleanly', () => {
    expect(
      getStartupRedirect({
        isHydrated: true,
        isAuthenticated: true,
        isProfileResolved: true,
        onboardingCompleted: false,
        currentSegment: '(tabs)',
      }),
    ).toBe('/onboarding?step=profile');

    expect(
      getStartupRedirect({
        isHydrated: true,
        isAuthenticated: true,
        isProfileResolved: true,
        onboardingCompleted: true,
        currentSegment: 'onboarding',
      }),
    ).toBe('/');
  });

  it('safely repairs failed_permanent attendance outbox items on requeue without deleting local data', async () => {
    const uid = 'uid-recover-test';
    await clearOwnerLocalData(uid);
    const ts = '2026-12-15T10:00:00.000Z';
    await saveLocalState(uid, EMPTY_APP_STATE, {
      ...EMPTY_APP_STATE,
      attendanceRecords: [
        {
          id: 'att_2026-12-15_slot-mxngms4i-t80mz',
          semesterId: 'sem-4',
          subjectId: 'sub-1',
          slotId: 'slot-mxngms4i-t80mz',
          date: '2026-12-15',
          status: 'PRESENT',
          slotType: 'lecture',
          markedAt: ts,
          createdAt: ts,
          updatedAt: ts,
          revision: 2,
          baseRevision: 1,
          lastSyncedRev: 1,
          syncStatus: 'pending',
        },
      ],
    }, { queueOutbox: false });

    await upsertOutboxFailures(
      uid,
      [
        {
          collection: 'attendanceRecords',
          docId: '2026-12-15__slot-mxngms4i-t80mz',
          operation: 'upsert',
          payload: {
            id: 'att_2026-12-15_slot-mxngms4i-t80mz',
            semesterId: 'sem-4',
            subjectId: 'sub-1',
            slotId: 'slot-mxngms4i-t80mz',
            date: '2026-12-15',
            status: 'PRESENT',
            deletedAt: null,
            updatedAt: ts,
            revision: 1,
          },
          clientUpdatedAt: ts,
          revision: 1,
        },
      ],
      {
        errorMessage: 'Cloud rejected write (invalid-argument).',
        permanent: true,
        nextRetryAt: null,
      },
    );

    await requeueFailedOutboxItems(uid);
    const outbox = await loadOutboxItems(uid);
    expect(outbox).toHaveLength(1);
    expect(outbox[0]?.status).toBe('pending');
    expect(outbox[0]?.lastError).toBeNull();
    const repaired = JSON.parse(outbox[0]!.payloadJson ?? '{}') as Record<string, unknown>;
    expect(repaired).not.toHaveProperty('deletedAt');
    expect(repaired.revision).toBe(2);

    const localAfter = await loadLocalState(uid);
    expect(localAfter.attendanceRecords).toHaveLength(1);
    await clearOwnerLocalData(uid);
  });
});
