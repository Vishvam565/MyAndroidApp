import { Navigate, Outlet } from 'react-router-dom';

import { ErrorState, LoadingState } from '@/components';
import { ROUTES } from '@/constants';
import { useStudentProfile } from '@/hooks';

export function RequireOnboarding() {
  const { profile, isLoading, loadError } = useStudentProfile();

  if (isLoading) {
    return (
      <div className="mx-auto max-w-md px-4 py-10">
        <LoadingState message="Loading your offline profile..." />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="mx-auto max-w-md px-4 py-10">
        <ErrorState
          title="Local database unavailable"
          description={loadError}
          onRetry={() => window.location.reload()}
        />
      </div>
    );
  }

  if (!profile || !profile.onboardingCompleted) {
    return <Navigate to={ROUTES.ONBOARDING} replace />;
  }

  return <Outlet />;
}
