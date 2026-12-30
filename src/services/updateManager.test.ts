import { describe, expect, it, vi } from 'vitest';

import {
  formatReleaseNotesBody,
  LATEST_RELEASE_NOTE,
} from '@/services/releaseNotes';
import {
  canApplyUpdateSafely,
  MIN_AUTO_CHECK_INTERVAL_MS,
  shouldRunAutoUpdateCheck,
} from '@/services/updateManager';

vi.mock('expo-constants', () => ({
  default: { expoConfig: { version: '1.0.0' } },
}));

vi.mock('expo-updates', () => ({
  isEnabled: true,
  channel: 'production',
  runtimeVersion: 'test-fp',
  checkForUpdateAsync: vi.fn(),
  fetchUpdateAsync: vi.fn(),
  reloadAsync: vi.fn(),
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

describe('updateManager & releaseNotes', () => {
  it('blocks update restart while syncing, pending outbox items, or unsaved edits exist', () => {
    expect(
      canApplyUpdateSafely({ isSyncing: true, pendingCount: 0 }).safe,
    ).toBe(false);
    expect(
      canApplyUpdateSafely({ isSyncing: false, pendingCount: 2 }).safe,
    ).toBe(false);
    expect(
      canApplyUpdateSafely({
        isSyncing: false,
        pendingCount: 0,
        hasUnsavedChanges: true,
      }).safe,
    ).toBe(false);
    expect(
      canApplyUpdateSafely({ isSyncing: false, pendingCount: 0 }).safe,
    ).toBe(true);
  });

  it('throttles automatic update checks within 15 minutes', () => {
    const now = Date.UTC(2026, 11, 26, 12, 0, 0);
    expect(shouldRunAutoUpdateCheck(null, now)).toBe(true);
    expect(
      shouldRunAutoUpdateCheck(new Date(now - 60_000).toISOString(), now),
    ).toBe(false);
    expect(
      shouldRunAutoUpdateCheck(
        new Date(now - MIN_AUTO_CHECK_INTERVAL_MS - 1).toISOString(),
        now,
      ),
    ).toBe(true);
  });

  it('formats release notes cleanly', () => {
    const body = formatReleaseNotesBody(LATEST_RELEASE_NOTE);
    expect(LATEST_RELEASE_NOTE.targetChannel).toBe('production');
    expect(body).toContain('• ');
  });
});
