import { useOnlineStatus } from '@/hooks';

export function OfflineBanner() {
  const isOnline = useOnlineStatus();

  if (isOnline) {
    return null;
  }

  return (
    <div
      role="status"
      className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-center text-xs font-medium text-amber-900"
    >
      Offline mode active — changes stay saved locally in IndexedDB.
    </div>
  );
}
