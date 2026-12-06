import { useState } from 'react';
import { Link } from 'react-router-dom';

import { Badge, Button, Card, ErrorState, Icon, LoadingState } from '@/components';
import { APP_NAME, ROUTES } from '@/constants';
import { useStudentProfile } from '@/hooks';
import type { StudentProfile, StudentProfileInput } from '@/types';

import { OnboardingCompletionView } from './OnboardingCompletionView';
import { StudentProfileForm } from './StudentProfileForm';

export function OnboardingFlow() {
  const {
    profile,
    isLoading,
    loadError,
    isSaving,
    mutationError,
    clearMutationError,
    createProfile,
    resetProfile,
  } = useStudentProfile();

  const [completedProfile, setCompletedProfile] = useState<StudentProfile | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  if (isLoading) {
    return <LoadingState message="Checking saved student profile..." />;
  }

  if (loadError) {
    return (
      <ErrorState
        title="Unable to check local profile"
        description={loadError}
        onRetry={() => window.location.reload()}
      />
    );
  }

  if (completedProfile) {
    return <OnboardingCompletionView profile={completedProfile} />;
  }

  // Prevent duplicate profiles unless the user explicitly resets first.
  if (profile) {
    return (
      <Card className="p-6">
        <div className="flex items-center justify-between gap-2">
          <Badge variant="primary">Profile Already Exists</Badge>
          <span className="text-xs text-aos-muted">{profile.academicYear}</span>
        </div>

        <h1 className="mt-3 text-xl font-extrabold tracking-tight text-aos-navy">
          {profile.studentName ? `Welcome back, ${profile.studentName}` : 'Profile Already Set Up'}
        </h1>
        <p className="mt-1.5 text-sm text-aos-muted">
          Duplicate profiles are prevented to keep your attendance history consistent. You can edit
          your saved details or explicitly reset to start fresh.
        </p>

        <dl className="mt-4 space-y-1.5 rounded-2xl border border-aos-border bg-aos-bg/70 p-3.5 text-xs">
          <div className="flex justify-between gap-2">
            <dt className="text-aos-muted">College</dt>
            <dd className="font-bold text-aos-navy">{profile.collegeName}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-aos-muted">Branch</dt>
            <dd className="font-bold text-aos-navy">{profile.department}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-aos-muted">Class</dt>
            <dd className="font-bold text-aos-navy">
              {profile.semester} • Div {profile.division} • Batch {profile.batch}
            </dd>
          </div>
        </dl>

        {mutationError ? (
          <p role="alert" className="mt-3 text-xs font-medium text-red-600 dark:text-red-400">
            {mutationError}
          </p>
        ) : null}

        <div className="mt-5 space-y-2.5">
          <Link to={ROUTES.DASHBOARD} className="block">
            <Button fullWidth size="lg">
              Go to Dashboard
            </Button>
          </Link>
          <Link to={`${ROUTES.PROFILE}?edit=1`} className="block">
            <Button fullWidth variant="outline">
              Edit Existing Profile
            </Button>
          </Link>

          {!confirmReset ? (
            <Button
              fullWidth
              variant="ghost"
              className="text-red-600 hover:bg-red-50 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-950/40"
              onClick={() => setConfirmReset(true)}
            >
              Reset Profile &amp; Start Fresh
            </Button>
          ) : (
            <div className="rounded-xl border border-red-200 bg-red-50/70 p-3 dark:border-red-900/60 dark:bg-red-950/30">
              <p className="text-xs font-medium text-red-800 dark:text-red-200">
                Confirm resetting your saved profile?
              </p>
              <div className="mt-2.5 flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="flex-1"
                  onClick={() => setConfirmReset(false)}
                  disabled={isSaving}
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  className="flex-1"
                  disabled={isSaving}
                  onClick={async () => {
                    try {
                      await resetProfile();
                      setConfirmReset(false);
                    } catch {
                      // Error handled in hook state
                    }
                  }}
                >
                  {isSaving ? 'Resetting...' : 'Yes, Reset'}
                </Button>
              </div>
            </div>
          )}
        </div>
      </Card>
    );
  }

  const handleCreate = async (input: StudentProfileInput) => {
    clearMutationError();
    try {
      const saved = await createProfile(input);
      setCompletedProfile(saved);
    } catch {
      // Error surfaced via mutationError
    }
  };

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <div className="aos-eyebrow">
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-aos-yellow" />
          <Icon name="sparkles" className="h-3.5 w-3.5 text-aos-yellow" />
          <span>{APP_NAME} Setup</span>
        </div>
        <h1 className="text-3xl font-extrabold tracking-tight text-aos-navy">
          Set up your <span className="aos-highlight">student profile.</span>
        </h1>
        <p className="text-sm text-aos-muted">
          Saved locally in IndexedDB — works completely offline.
        </p>
      </div>

      <StudentProfileForm
        mode="create"
        isSubmitting={isSaving}
        submitError={mutationError}
        onSubmit={handleCreate}
      />
    </div>
  );
}
