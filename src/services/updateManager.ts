import Constants from 'expo-constants';
import * as Network from 'expo-network';
import * as Updates from 'expo-updates';
import { Platform } from 'react-native';

import { checkGitHubLatestRelease } from '@/services/githubReleaseUpdater';
import { LATEST_RELEASE_NOTE, type ReleaseNoteEntry } from '@/services/releaseNotes';

export type OtaUpdateStatus =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'offline'
  | 'unsupported'
  | 'error';

export type UpdateSource = 'github-release' | 'eas-ota' | null;

export interface OtaUpdateState {
  status: OtaUpdateStatus;
  source: UpdateSource;
  isSupported: boolean;
  availableUpdateId: string | null;
  downloadedUpdateId: string | null;
  downloadUrl: string | null;
  releaseUrl: string | null;
  lastCheckedAt: string | null;
  errorMessage: string | null;
  releaseNote: ReleaseNoteEntry;
}

export interface UpdateSafetyContext {
  isSyncing: boolean;
  pendingCount: number;
  hasUnsavedChanges?: boolean;
}

export const MIN_AUTO_CHECK_INTERVAL_MS = 30 * 60 * 1000;

export function createInitialOtaUpdateState(): OtaUpdateState {
  return {
    status: 'idle',
    source: null,
    isSupported: Platform.OS !== 'web',
    availableUpdateId: null,
    downloadedUpdateId: null,
    downloadUrl: null,
    releaseUrl: null,
    lastCheckedAt: null,
    errorMessage: null,
    releaseNote: LATEST_RELEASE_NOTE,
  };
}

export function canApplyUpdateSafely(ctx: UpdateSafetyContext): {
  safe: boolean;
  reason: string | null;
} {
  if (ctx.hasUnsavedChanges) {
    return {
      safe: false,
      reason: 'Please save or finish your current edits before restarting AttendanceOS.',
    };
  }
  if (ctx.isSyncing) {
    return {
      safe: false,
      reason: 'Cloud Sync is currently running. Please wait a few seconds before restarting.',
    };
  }
  if (ctx.pendingCount > 0) {
    return {
      safe: false,
      reason: `${ctx.pendingCount} local change(s) are still queued for Cloud Sync. Wait for sync to finish or keep them safely stored on this device.`,
    };
  }
  return { safe: true, reason: null };
}

export function shouldRunAutoUpdateCheck(
  lastCheckedAt: string | null,
  nowMs: number = Date.now(),
): boolean {
  if (!lastCheckedAt) return true;
  const parsed = Date.parse(lastCheckedAt);
  if (Number.isNaN(parsed)) return true;
  return nowMs - parsed >= MIN_AUTO_CHECK_INTERVAL_MS;
}

async function isDeviceOnline(): Promise<boolean> {
  try {
    const net = await Network.getNetworkStateAsync();
    return net.isConnected !== false && net.isInternetReachable !== false;
  } catch {
    return true;
  }
}

export async function checkForOtaUpdate(options: {
  manual?: boolean;
  lastCheckedAt?: string | null;
} = {}): Promise<Partial<OtaUpdateState>> {
  if (Platform.OS === 'web') {
    return {
      status: 'unsupported',
      source: null,
      isSupported: false,
      errorMessage: options.manual
        ? 'Automatic APK/OTA updates are only active on mobile builds.'
        : null,
    };
  }

  if (!options.manual && !shouldRunAutoUpdateCheck(options.lastCheckedAt ?? null)) {
    return {};
  }

  const online = await isDeviceOnline();
  if (!online) {
    return {
      status: 'offline',
      errorMessage: options.manual
        ? 'You are offline. Connect to the internet to check for updates.'
        : null,
    };
  }

  const nowISO = new Date().toISOString();
  const currentVersion = Constants.expoConfig?.version ?? '1.0.0';
  const ghResult = await checkGitHubLatestRelease(currentVersion);
  if (ghResult.hasUpdate && ghResult.releaseNote) {
    return {
      status: 'available',
      source: 'github-release',
      isSupported: true,
      availableUpdateId: ghResult.releaseNote.releaseId,
      downloadUrl: ghResult.downloadUrl,
      releaseUrl: ghResult.releaseUrl,
      lastCheckedAt: nowISO,
      errorMessage: null,
      releaseNote: ghResult.releaseNote,
    };
  }

  if (!Updates.isEnabled) {
    return {
      status: 'up-to-date',
      source: null,
      isSupported: true,
      availableUpdateId: null,
      downloadUrl: null,
      releaseUrl: null,
      lastCheckedAt: nowISO,
      errorMessage: null,
    };
  }

  try {
    const result = await Updates.checkForUpdateAsync();
    if (result.isAvailable) {
      return {
        status: 'available',
        source: 'eas-ota',
        isSupported: true,
        availableUpdateId: result.manifest?.id ?? LATEST_RELEASE_NOTE.releaseId,
        downloadUrl: null,
        releaseUrl: null,
        lastCheckedAt: nowISO,
        errorMessage: null,
        releaseNote: LATEST_RELEASE_NOTE,
      };
    }
    return {
      status: 'up-to-date',
      source: null,
      isSupported: true,
      availableUpdateId: null,
      downloadUrl: null,
      releaseUrl: null,
      lastCheckedAt: nowISO,
      errorMessage: null,
    };
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : 'Could not check for updates right now.';
    return {
      status: 'error',
      lastCheckedAt: nowISO,
      errorMessage: msg,
    };
  }
}

export async function downloadOtaUpdate(): Promise<Partial<OtaUpdateState>> {
  if (Platform.OS === 'web' || !Updates.isEnabled) {
    return {
      status: 'unsupported',
      isSupported: false,
      errorMessage: 'OTA download is only supported in installed APK builds.',
    };
  }

  const online = await isDeviceOnline();
  if (!online) {
    return {
      status: 'offline',
      errorMessage: 'Offline: connect to the internet to download the update.',
    };
  }

  try {
    const fetchRes = await Updates.fetchUpdateAsync();
    if (fetchRes.isNew) {
      return {
        status: 'ready',
        downloadedUpdateId:
          fetchRes.manifest?.id ?? LATEST_RELEASE_NOTE.releaseId,
        errorMessage: null,
      };
    }
    return {
      status: 'up-to-date',
      errorMessage: null,
    };
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : 'Failed to download update. Your current app data remains safe.';
    return {
      status: 'error',
      errorMessage: msg,
    };
  }
}

export async function applyOtaUpdateSafely(
  safety: UpdateSafetyContext,
  options: { allowWithPendingQueue?: boolean } = {},
): Promise<{ applied: boolean; reason: string | null }> {
  if (Platform.OS === 'web' || !Updates.isEnabled) {
    return { applied: false, reason: 'OTA reload is not active in this runtime.' };
  }

  const check = canApplyUpdateSafely(safety);
  if (!check.safe) {
    if (options.allowWithPendingQueue && !safety.isSyncing && !safety.hasUnsavedChanges) {
      // Safe to restart: local AsyncStorage outbox is persisted on disk and will sync after restart.
    } else {
      return { applied: false, reason: check.reason };
    }
  }

  await Updates.reloadAsync();
  return { applied: true, reason: null };
}
