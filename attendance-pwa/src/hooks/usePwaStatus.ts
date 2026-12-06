import { useSyncExternalStore } from 'react';

import { getPwaStateSnapshot, subscribePwaState, type PwaState } from '@/services';

export function usePwaStatus(): PwaState {
  return useSyncExternalStore(subscribePwaState, getPwaStateSnapshot, getPwaStateSnapshot);
}
