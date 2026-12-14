import AsyncStorage from '@react-native-async-storage/async-storage';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  clearOwnerLocalData,
  computeSyncCounters,
  EMPTY_APP_STATE,
  loadLocalState,
  loadOutboxItems,
  requeueFailedOutboxItems,
  replaceMergedLocalState,
  saveLocalState,
  upsertOutboxFailures,
} from '@/services/localDb';
import { buildBackupPayload, parseBackupJson } from '@/services/storage';
import type { AppPersistedState } from '@/types/domain';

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
});
