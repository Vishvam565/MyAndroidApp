import { Link, Outlet } from 'react-router-dom';

import { Badge, BottomNav, OfflineBanner } from '@/components';
import { APP_NAME, ROUTES } from '@/constants';
import { useOnlineStatus } from '@/hooks';

export function AppShell() {
  const isOnline = useOnlineStatus();

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur-md pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex h-14 max-w-lg items-center justify-between px-4">
          <Link to={ROUTES.DASHBOARD} className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-600 text-xs font-bold text-white">
              A
            </span>
            <span className="text-base font-bold tracking-tight text-slate-900">{APP_NAME}</span>
          </Link>
          <div className="flex items-center gap-2">
            <Badge variant={isOnline ? 'success' : 'warning'}>
              {isOnline ? 'Online' : 'Offline'}
            </Badge>
            <Link
              to={ROUTES.ONBOARDING}
              className="rounded-lg px-2.5 py-1 text-xs font-medium text-indigo-600 hover:bg-indigo-50"
            >
              Setup
            </Link>
          </div>
        </div>
        <OfflineBanner />
      </header>

      <main className="mx-auto max-w-lg px-4 pt-4 pb-24">
        <Outlet />
      </main>

      <BottomNav />
    </div>
  );
}
