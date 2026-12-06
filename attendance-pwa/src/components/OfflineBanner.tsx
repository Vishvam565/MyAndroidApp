import { useOnlineStatus } from '@/hooks';

export function OfflineBanner() {
  const isOnline = useOnlineStatus();

  if (isOnline) {
    return null;
  }

  return (
    <div
      role="status"
      className="border-b border-aos-border bg-[#102442] px-4 py-1.5 text-center text-xs font-semibold text-white dark:bg-[#121214]"
    >
      <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-aos-yellow" />
      Offline mode — viewing local IndexedDB schedule &amp; attendance.
    </div>
  );
}
