import { Button, Icon } from '@/components/ui';
import { usePwaStatus } from '@/hooks';
import { applyPwaUpdate, dismissPwaUpdate } from '@/services';

export function PwaUpdateBanner() {
  const { needRefresh, isUpdating } = usePwaStatus();

  if (!needRefresh) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="border-b border-aos-yellow/50 bg-[#102442] px-4 py-2 text-xs text-white dark:border-[#26262a] dark:bg-[#121214]"
    >
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Icon name="refresh" className="h-4 w-4 text-aos-yellow" />
          <span>
            A new version of <strong>AttendanceOS</strong> is ready. Your offline data remains safe.
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={dismissPwaUpdate}
            disabled={isUpdating}
            className="rounded-full px-2.5 py-1 text-xs font-semibold text-slate-300 hover:text-white"
          >
            Later
          </button>
          <Button size="sm" variant="primary" disabled={isUpdating} onClick={applyPwaUpdate}>
            {isUpdating ? 'Updating...' : 'Update Safely'}
          </Button>
        </div>
      </div>
    </div>
  );
}
