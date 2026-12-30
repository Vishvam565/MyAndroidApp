import * as BackgroundTask from 'expo-background-task';
import { BackgroundTaskResult, BackgroundTaskStatus } from 'expo-background-task';
import * as Network from 'expo-network';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';

import { isFirebaseConfigured } from '@/config/firebase';
import { ensureAutoFirebaseSession } from '@/services/authService';
import { syncWithFirestore } from '@/services/firestoreSyncService';

export const BACKGROUND_SYNC_TASK_NAME = 'ATTENDANCEOS_BACKGROUND_SYNC';
export const AUTO_SYNC_INTERVAL_MINUTES = 150;
export const AUTO_SYNC_INTERVAL_MS = AUTO_SYNC_INTERVAL_MINUTES * 60 * 1000;
export const FOREGROUND_RESUME_MIN_INTERVAL_MS = 10 * 60 * 1000;

let taskDefinitionAttempted = false;

export function defineBackgroundSyncTaskIfNeeded(): void {
  if (taskDefinitionAttempted || Platform.OS === 'web') return;
  taskDefinitionAttempted = true;

  try {
    const alreadyDefined =
      typeof TaskManager.isTaskDefined === 'function' &&
      TaskManager.isTaskDefined(BACKGROUND_SYNC_TASK_NAME);
    if (alreadyDefined) return;

    TaskManager.defineTask(BACKGROUND_SYNC_TASK_NAME, async () => {
      try {
        console.info('[BackgroundSync] Task triggered');
        if (!isFirebaseConfigured()) {
          return BackgroundTaskResult.Success;
        }
        const net = await Network.getNetworkStateAsync();
        const online =
          net.isConnected !== false && net.isInternetReachable !== false;
        if (!online) {
          console.info('[BackgroundSync] Skipped: device offline');
          return BackgroundTaskResult.Success;
        }
        const user = await ensureAutoFirebaseSession();
        if (!user?.uid) {
          console.info('[BackgroundSync] Skipped: no signed-in cloud account');
          return BackgroundTaskResult.Success;
        }
        const res = await syncWithFirestore(user.uid);
        console.info('[BackgroundSync] Completed:', {
          userId: user.uid,
          pushedCount: res.pushedCount,
          syncedAt: res.syncedAt,
        });
        return BackgroundTaskResult.Success;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn('[BackgroundSync] Deferred:', msg);
        return BackgroundTaskResult.Failed;
      }
    });
  } catch (err) {
    console.warn('[BackgroundSync] Task definition skipped:', err);
  }
}

defineBackgroundSyncTaskIfNeeded();

export async function registerBackgroundSyncAsync(): Promise<{
  registered: boolean;
  reason?: string;
}> {
  if (Platform.OS === 'web') {
    return { registered: false, reason: 'web-unsupported' };
  }
  defineBackgroundSyncTaskIfNeeded();

  try {
    const status = await BackgroundTask.getStatusAsync();
    if (status !== BackgroundTaskStatus.Available) {
      return { registered: false, reason: 'restricted' };
    }
    const alreadyRegistered =
      await TaskManager.isTaskRegisteredAsync(BACKGROUND_SYNC_TASK_NAME);
    if (alreadyRegistered) {
      return { registered: true };
    }
    await BackgroundTask.registerTaskAsync(BACKGROUND_SYNC_TASK_NAME, {
      minimumInterval: AUTO_SYNC_INTERVAL_MINUTES,
    });
    console.info('[BackgroundSync] Registered periodic task', {
      intervalMinutes: AUTO_SYNC_INTERVAL_MINUTES,
    });
    return { registered: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn('[BackgroundSync] Registration skipped:', msg);
    return { registered: false, reason: msg };
  }
}

export async function unregisterBackgroundSyncAsync(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const registered =
      await TaskManager.isTaskRegisteredAsync(BACKGROUND_SYNC_TASK_NAME);
    if (registered) {
      await BackgroundTask.unregisterTaskAsync(BACKGROUND_SYNC_TASK_NAME);
      console.info('[BackgroundSync] Unregistered periodic task');
    }
  } catch (err) {
    console.warn('[BackgroundSync] Unregister skipped:', err);
  }
}

export function computeNextAutoSyncAt(
  lastSyncedAt: string | null,
  pendingCount: number,
  nowMs: number = Date.now(),
): string | null {
  if (pendingCount > 0) {
    return new Date(nowMs).toISOString();
  }
  if (!lastSyncedAt) {
    return null;
  }
  const lastMs = Date.parse(lastSyncedAt);
  if (Number.isNaN(lastMs)) return null;
  return new Date(lastMs + AUTO_SYNC_INTERVAL_MS).toISOString();
}

export function shouldSyncOnForegroundResume(
  lastSyncedAt: string | null,
  pendingCount: number,
  nowMs: number = Date.now(),
): boolean {
  if (pendingCount > 0) return true;
  if (!lastSyncedAt) return true;
  const lastMs = Date.parse(lastSyncedAt);
  if (Number.isNaN(lastMs)) return true;
  return nowMs - lastMs >= FOREGROUND_RESUME_MIN_INTERVAL_MS;
}
