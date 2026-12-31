import { getAnalytics, isSupported } from 'firebase/analytics';
import { getApp, getApps } from 'firebase/app';

import { FIREBASE_CONFIG, isBackendConfigured } from '@/config';

/**
 * Web-only Analytics initializer.
 * Uses a static import in this .web.ts module so Metro does not emit a fragile
 * lazy async chunk that fails with "Requiring unknown module" on initial load.
 */
export async function initWebAnalyticsSafely(): Promise<void> {
  if (!isBackendConfigured() || !FIREBASE_CONFIG.measurementId) return;
  if (getApps().length === 0) return;

  try {
    if (await isSupported()) {
      getAnalytics(getApp());
    }
  } catch {
    // Analytics is optional and must never block offline or core attendance flows.
  }
}
