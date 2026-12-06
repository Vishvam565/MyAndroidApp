import { registerSW } from 'virtual:pwa-register';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export interface PwaState {
  isSupported: boolean;
  isOfflineReady: boolean;
  needRefresh: boolean;
  isUpdating: boolean;
  canInstall: boolean;
  isStandalone: boolean;
  persistentStorage: boolean | null;
  lastCheckedAt: string | null;
  error: string | null;
}

export interface PwaRegistrationHandlers {
  onNeedRefresh?: () => void;
  onOfflineReady?: () => void;
}

function detectStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  const standaloneDisplay =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  const iosStandalone =
    typeof navigator !== 'undefined' &&
    Boolean((navigator as unknown as { standalone?: boolean }).standalone);
  return standaloneDisplay || iosStandalone;
}

function detectSwSupport(): boolean {
  return typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
}

const initialState: PwaState = {
  isSupported: detectSwSupport(),
  isOfflineReady: false,
  needRefresh: false,
  isUpdating: false,
  canInstall: false,
  isStandalone: detectStandaloneMode(),
  persistentStorage: null,
  lastCheckedAt: null,
  error: null,
};

let state: PwaState = { ...initialState };
let updateRunner: ((reloadPage?: boolean) => Promise<void>) | null = null;
let swRegistration: ServiceWorkerRegistration | null = null;
let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
let isInitialized = false;

const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

function updateState(patch: Partial<PwaState>): void {
  state = { ...state, ...patch };
  notifyListeners();
}

export function getPwaStateSnapshot(): PwaState {
  return state;
}

export function subscribePwaState(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function initPwaServiceWorker(handlers: PwaRegistrationHandlers = {}): () => Promise<void> {
  if (typeof window !== 'undefined' && !isInitialized) {
    isInitialized = true;

    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      deferredInstallPrompt = event as BeforeInstallPromptEvent;
      updateState({ canInstall: true });
    });

    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      updateState({ canInstall: false, isStandalone: true });
    });

    if (typeof navigator !== 'undefined' && navigator.storage?.persisted) {
      navigator.storage
        .persisted()
        .then((persisted) => {
          updateState({ persistentStorage: persisted });
        })
        .catch(() => {
          updateState({ persistentStorage: null });
        });
    }
  }

  const updateFn = registerSW({
    immediate: true,
    onNeedRefresh() {
      updateState({ needRefresh: true, error: null });
      handlers.onNeedRefresh?.();
    },
    onOfflineReady() {
      updateState({ isOfflineReady: true, error: null });
      handlers.onOfflineReady?.();
    },
    onRegisteredSW(_swUrl, registration) {
      swRegistration = registration ?? null;
      updateState({
        isSupported: detectSwSupport(),
        lastCheckedAt: new Date().toISOString(),
        error: null,
      });
    },
    onRegisterError(err: unknown) {
      updateState({
        error: err instanceof Error ? err.message : 'Service worker registration failed.',
      });
    },
  });

  updateRunner = updateFn;
  return updateFn;
}

/**
 * Applies a pending Service Worker update safely without clearing IndexedDB or localStorage.
 */
export async function applyPwaUpdate(): Promise<void> {
  if (!updateRunner) {
    return;
  }
  updateState({ isUpdating: true, error: null });
  try {
    await updateRunner(true);
    updateState({ needRefresh: false, isUpdating: false });
  } catch (err: unknown) {
    updateState({
      isUpdating: false,
      error: err instanceof Error ? err.message : 'Unable to apply update safely.',
    });
  }
}

export function dismissPwaUpdate(): void {
  updateState({ needRefresh: false });
}

export async function checkForPwaUpdate(): Promise<'updated' | 'up-to-date' | 'unavailable'> {
  if (!swRegistration) {
    if (typeof navigator !== 'undefined' && navigator.serviceWorker?.getRegistration) {
      swRegistration = (await navigator.serviceWorker.getRegistration()) ?? null;
    }
  }

  if (!swRegistration) {
    return 'unavailable';
  }

  try {
    await swRegistration.update();
    updateState({ lastCheckedAt: new Date().toISOString(), error: null });
    return swRegistration.waiting ? 'updated' : 'up-to-date';
  } catch (err: unknown) {
    updateState({
      error: err instanceof Error ? err.message : 'Update check skipped while offline.',
    });
    return 'unavailable';
  }
}

export async function promptPwaInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferredInstallPrompt) {
    return 'unavailable';
  }

  await deferredInstallPrompt.prompt();
  const choice = await deferredInstallPrompt.userChoice;
  if (choice.outcome === 'accepted') {
    deferredInstallPrompt = null;
    updateState({ canInstall: false });
  }
  return choice.outcome;
}

export async function requestPersistentLocalStorage(): Promise<boolean | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
    return null;
  }
  try {
    const granted = await navigator.storage.persist();
    updateState({ persistentStorage: granted });
    return granted;
  } catch {
    return state.persistentStorage;
  }
}

export function resetPwaStateForTesting(): void {
  updateRunner = null;
  swRegistration = null;
  deferredInstallPrompt = null;
  isInitialized = false;
  state = { ...initialState };
  notifyListeners();
}
