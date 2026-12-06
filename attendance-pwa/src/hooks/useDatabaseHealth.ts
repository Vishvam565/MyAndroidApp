import { useEffect, useState } from 'react';

import { getDatabaseHealth } from '@/services';
import type { DatabaseHealthSummary } from '@/types';

interface UseDatabaseHealthResult {
  health: DatabaseHealthSummary | null;
  error: string | null;
  isLoading: boolean;
}

export function useDatabaseHealth(): UseDatabaseHealthResult {
  const [health, setHealth] = useState<DatabaseHealthSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  useEffect(() => {
    let active = true;

    getDatabaseHealth()
      .then((summary) => {
        if (active) {
          setHealth(summary);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          const message = err instanceof Error ? err.message : 'Failed to initialize IndexedDB';
          setError(message);
        }
      })
      .finally(() => {
        if (active) {
          setIsLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  return { health, error, isLoading };
}
