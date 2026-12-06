import { Outlet } from 'react-router-dom';

import { OfflineBanner } from '@/components';

export function OnboardingLayout() {
  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900">
      <OfflineBanner />
      <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center px-4 py-8">
        <Outlet />
      </main>
    </div>
  );
}
