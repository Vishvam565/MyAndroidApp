import { describe, expect, it, vi } from 'vitest';

import {
  AUTO_SYNC_INTERVAL_MS,
  BACKGROUND_SYNC_TASK_NAME,
  computeNextAutoSyncAt,
  FOREGROUND_RESUME_MIN_INTERVAL_MS,
  registerBackgroundSyncAsync,
  shouldSyncOnForegroundResume,
} from '@/services/backgroundSync';
import { getWatchedCloudListenerSpecs } from '@/services/firestoreSyncService';

const registerTaskAsyncMock = vi.fn(
  async (_taskName: string, _options?: unknown) => {},
);
const isTaskRegisteredAsyncMock = vi.fn(async () => false);
const getStatusAsyncMock = vi.fn(async () => 2);

vi.mock('expo-constants', () => ({
  default: { expoConfig: { version: '1.0.0', extra: { eas: { projectId: 'test' } } } },
}));

vi.mock('expo-updates', () => ({
  isEnabled: false,
  channel: 'production',
  runtimeVersion: 'test-fp',
  updateId: null,
}));

vi.mock('expo-background-task', () => ({
  BackgroundTaskStatus: { Restricted: 1, Available: 2 },
  BackgroundTaskResult: { Success: 1, Failed: 2 },
  getStatusAsync: () => getStatusAsyncMock(),
  registerTaskAsync: (taskName: string, options?: unknown) =>
    registerTaskAsyncMock(taskName, options),
  unregisterTaskAsync: vi.fn(async () => {}),
}));

vi.mock('expo-task-manager', () => ({
  isTaskDefined: vi.fn(() => true),
  defineTask: vi.fn(),
  isTaskRegisteredAsync: () => isTaskRegisteredAsyncMock(),
}));

vi.mock('expo-network', () => ({
  getNetworkStateAsync: vi.fn(async () => ({
    isConnected: true,
    isInternetReachable: true,
  })),
}));

vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
}));

describe('backgroundSync & cloud listener specs', () => {
  it('watches meta/profile and meta/settings as direct docs instead of a meta collection query', () => {
    const specs = getWatchedCloudListenerSpecs('user-123');
    const metaSpecs = specs.filter((s) => s.collection === 'meta');
    expect(metaSpecs).toHaveLength(2);
    expect(metaSpecs.every((s) => s.kind === 'doc')).toBe(true);
    expect(metaSpecs.map((s) => s.path)).toEqual([
      'users/user-123/meta/profile',
      'users/user-123/meta/settings',
    ]);
    expect(
      specs.some((s) => s.kind === 'collection' && (s.collection as string) === 'meta'),
    ).toBe(false);
  });

  it('registers background sync idempotently without duplicating tasks', async () => {
    registerTaskAsyncMock.mockClear();
    isTaskRegisteredAsyncMock.mockResolvedValueOnce(false);
    const first = await registerBackgroundSyncAsync();
    expect(first.registered).toBe(true);
    expect(registerTaskAsyncMock).toHaveBeenCalledTimes(1);
    expect(registerTaskAsyncMock).toHaveBeenCalledWith(
      BACKGROUND_SYNC_TASK_NAME,
      { minimumInterval: 150 },
    );

    isTaskRegisteredAsyncMock.mockResolvedValueOnce(true);
    const second = await registerBackgroundSyncAsync();
    expect(second.registered).toBe(true);
    expect(registerTaskAsyncMock).toHaveBeenCalledTimes(1);
  });

  it('computes next auto sync time and foreground resume eligibility', () => {
    const now = Date.UTC(2026, 11, 26, 18, 0, 0);
    const lastSync = new Date(now - 5 * 60 * 1000).toISOString();

    expect(shouldSyncOnForegroundResume(lastSync, 0, now)).toBe(false);
    expect(shouldSyncOnForegroundResume(lastSync, 1, now)).toBe(true);
    expect(
      shouldSyncOnForegroundResume(
        new Date(now - FOREGROUND_RESUME_MIN_INTERVAL_MS - 1).toISOString(),
        0,
        now,
      ),
    ).toBe(true);

    expect(computeNextAutoSyncAt(lastSync, 0, now)).toBe(
      new Date(Date.parse(lastSync) + AUTO_SYNC_INTERVAL_MS).toISOString(),
    );
  });
});
