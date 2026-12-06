import { registerSW } from 'virtual:pwa-register';

export interface PwaRegistrationHandlers {
  onNeedRefresh?: () => void;
  onOfflineReady?: () => void;
}

export function initPwaServiceWorker(handlers: PwaRegistrationHandlers = {}): () => Promise<void> {
  return registerSW({
    immediate: true,
    onNeedRefresh() {
      handlers.onNeedRefresh?.();
    },
    onOfflineReady() {
      handlers.onOfflineReady?.();
    },
  });
}
