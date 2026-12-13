import AsyncStorage from '@react-native-async-storage/async-storage';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  clearOwnerLocalData,
  EMPTY_APP_STATE,
  loadLocalState,
  replaceMergedLocalState,
  saveLocalState,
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
});
