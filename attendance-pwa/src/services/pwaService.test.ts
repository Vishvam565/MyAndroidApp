import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const updateSWMock = vi.fn(async () => undefined);
let capturedCallbacks: {
  onNeedRefresh?: () => void;
  onOfflineReady?: () => void;
  onRegisteredSW?: (swUrl: string, reg?: ServiceWorkerRegistration) => void;
  onRegisterError?: (err: unknown) => void;
} = {};

vi.mock('virtual:pwa-register', () => ({
  registerSW: vi.fn((opts = {}) => {
    capturedCallbacks = opts;
    return updateSWMock;
  }),
}));

import {
  applyPwaUpdate,
  checkForPwaUpdate,
  dismissPwaUpdate,
  getPwaStateSnapshot,
  initPwaServiceWorker,
  promptPwaInstall,
  resetPwaStateForTesting,
} from './pwaService';

describe('pwaService (Safe SW Updates, Offline Ready & Install Prompt)', () => {
  beforeEach(() => {
    resetPwaStateForTesting();
    updateSWMock.mockClear();
    capturedCallbacks = {};
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('tracks offline-ready and prompted update states without forcing automatic reloads', async () => {
    const needRefreshSpy = vi.fn();
    const offlineReadySpy = vi.fn();

    initPwaServiceWorker({
      onNeedRefresh: needRefreshSpy,
      onOfflineReady: offlineReadySpy,
    });

    expect(getPwaStateSnapshot().isOfflineReady).toBe(false);
    expect(getPwaStateSnapshot().needRefresh).toBe(false);

    capturedCallbacks.onOfflineReady?.();
    expect(getPwaStateSnapshot().isOfflineReady).toBe(true);
    expect(offlineReadySpy).toHaveBeenCalledTimes(1);

    capturedCallbacks.onNeedRefresh?.();
    expect(getPwaStateSnapshot().needRefresh).toBe(true);
    expect(needRefreshSpy).toHaveBeenCalledTimes(1);
    expect(updateSWMock).not.toHaveBeenCalled();

    // User can dismiss safely without applying immediately
    dismissPwaUpdate();
    expect(getPwaStateSnapshot().needRefresh).toBe(false);
    expect(updateSWMock).not.toHaveBeenCalled();

    // User triggers explicit safe update
    capturedCallbacks.onNeedRefresh?.();
    await applyPwaUpdate();
    expect(updateSWMock).toHaveBeenCalledWith(true);
    expect(getPwaStateSnapshot().needRefresh).toBe(false);
    expect(getPwaStateSnapshot().isUpdating).toBe(false);
  });

  it('checks for service worker updates safely and records errors if registration fails', async () => {
    const updateMock = vi.fn(async () => undefined);
    const mockReg = {
      waiting: null,
      update: updateMock,
    } as unknown as ServiceWorkerRegistration;

    initPwaServiceWorker();
    capturedCallbacks.onRegisteredSW?.('/sw.js', mockReg);

    const status = await checkForPwaUpdate();
    expect(status).toBe('up-to-date');
    expect(updateMock).toHaveBeenCalledTimes(1);
    expect(getPwaStateSnapshot().lastCheckedAt).toBeTruthy();

    capturedCallbacks.onRegisterError?.(new Error('Registration blocked'));
    expect(getPwaStateSnapshot().error).toBe('Registration blocked');
  });

  it('captures beforeinstallprompt for Android Chrome installation', async () => {
    const listeners = new Map<string, (e: Event) => void>();
    vi.stubGlobal('window', {
      addEventListener: (type: string, cb: (e: Event) => void) => listeners.set(type, cb),
      matchMedia: () => ({ matches: false }),
    });

    initPwaServiceWorker();

    const promptSpy = vi.fn(async () => undefined);
    const installEvent = {
      preventDefault: vi.fn(),
      platforms: ['android'],
      prompt: promptSpy,
      userChoice: Promise.resolve({ outcome: 'accepted' as const, platform: 'android' }),
    } as unknown as Event;

    listeners.get('beforeinstallprompt')?.(installEvent);
    expect(getPwaStateSnapshot().canInstall).toBe(true);

    const outcome = await promptPwaInstall();
    expect(outcome).toBe('accepted');
    expect(promptSpy).toHaveBeenCalledTimes(1);
    expect(getPwaStateSnapshot().canInstall).toBe(false);
  });
});
