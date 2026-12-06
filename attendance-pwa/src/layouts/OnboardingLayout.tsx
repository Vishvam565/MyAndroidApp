import { Outlet, useLocation } from 'react-router-dom';

import { OfflineBanner, PwaUpdateBanner } from '@/components';

export function OnboardingLayout() {
  const location = useLocation();

  return (
    <div className="aos-app relative overflow-x-clip">
      <OfflineBanner />
      <PwaUpdateBanner />
      <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-between px-4 py-8">
        <div key={location.pathname} className="animate-glass-screen flex flex-1 flex-col">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
