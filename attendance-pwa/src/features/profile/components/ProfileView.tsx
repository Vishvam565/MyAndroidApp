import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Icon,
  LoadingState,
  PageHeader,
  Switch,
  type IconName,
} from '@/components';
import { MOCK_SUBJECTS, ROUTES } from '@/constants';
import { StudentProfileForm } from '@/features/onboarding';
import { useStudentProfile, useTheme } from '@/hooks';
import type { StudentProfileInput } from '@/types';
import { getProfileInitials } from '@/utils';

interface ProfileLinkRowProps {
  to: string;
  icon: IconName;
  title: string;
  subtitle: string;
}

function ProfileLinkRow({ to, icon, title, subtitle }: ProfileLinkRowProps) {
  return (
    <Link
      to={to}
      className="flex items-center justify-between gap-3 rounded-2xl p-2.5 transition-all duration-150 hover:bg-aos-bg active:scale-[0.98]"
    >
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-aos-yellow/25 text-[#102442] dark:text-aos-yellow">
          <Icon name={icon} className="h-4.5 w-4.5" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-bold text-aos-navy">{title}</p>
          <p className="truncate text-xs text-aos-muted">{subtitle}</p>
        </div>
      </div>
      <Icon name="chevron-right" className="h-4 w-4 shrink-0 text-aos-muted" />
    </Link>
  );
}

export function ProfileView() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { theme, toggleTheme } = useTheme();
  const {
    profile,
    isLoading,
    loadError,
    isSaving,
    mutationError,
    clearMutationError,
    updateProfile,
    resetProfile,
  } = useStudentProfile();

  const [isEditing, setIsEditing] = useState(() => searchParams.get('edit') === '1');
  const [updateSuccess, setUpdateSuccess] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const totalCredits = MOCK_SUBJECTS.reduce((sum, subject) => sum + subject.credits, 0);

  const openEditMode = () => {
    clearMutationError();
    setUpdateSuccess(false);
    setIsEditing(true);
  };

  const closeEditMode = () => {
    clearMutationError();
    setIsEditing(false);
    if (searchParams.has('edit')) {
      setSearchParams({}, { replace: true });
    }
  };

  const handleUpdate = async (input: StudentProfileInput) => {
    clearMutationError();
    try {
      await updateProfile(input);
      setIsEditing(false);
      setUpdateSuccess(true);
      if (searchParams.has('edit')) {
        setSearchParams({}, { replace: true });
      }
    } catch {
      // Error surfaced via mutationError
    }
  };

  const handleReset = async () => {
    try {
      await resetProfile();
      setConfirmReset(false);
      navigate(ROUTES.ONBOARDING, { replace: true });
    } catch {
      // Error surfaced via mutationError
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Profile"
        subtitle="Saved student details & preferences"
        action={
          <Link
            to={ROUTES.SETTINGS}
            aria-label="Open Settings"
            className="flex h-10 w-10 items-center justify-center rounded-full border border-aos-border bg-aos-surface text-aos-navy shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-aos-yellow active:scale-95"
          >
            <Icon name="settings" className="h-5 w-5" />
          </Link>
        }
      />

      {isLoading ? <LoadingState message="Loading student profile..." /> : null}

      {!isLoading && loadError ? (
        <ErrorState
          title="Could not load student profile"
          description={loadError}
          onRetry={() => window.location.reload()}
        />
      ) : null}

      {!isLoading && !loadError && !profile ? (
        <EmptyState
          icon="user"
          title="No student profile saved"
          description="Complete onboarding once to save your college, branch, semester, and batch offline."
          actionLabel="Start Onboarding"
          onAction={() => navigate(ROUTES.ONBOARDING)}
        />
      ) : null}

      {!isLoading && !loadError && profile ? (
        <>
          {updateSuccess ? (
            <Card
              role="status"
              className="flex items-center justify-between border-emerald-300 bg-emerald-50/80 py-2.5 dark:border-emerald-800/60 dark:bg-emerald-950/40"
            >
              <div className="flex items-center gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-200">
                <Icon
                  name="check-circle"
                  className="h-4 w-4 text-emerald-600 dark:text-emerald-400"
                />
                <span>Profile updated and saved offline.</span>
              </div>
              <button
                type="button"
                aria-label="Dismiss update message"
                onClick={() => setUpdateSuccess(false)}
                className="text-emerald-700 dark:text-emerald-300"
              >
                <Icon name="x" className="h-4 w-4" />
              </button>
            </Card>
          ) : null}

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="space-y-5">
              {isEditing ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-extrabold text-aos-navy">Edit Student Profile</h2>
                    <Badge variant="primary">Dexie Sync</Badge>
                  </div>
                  <StudentProfileForm
                    mode="edit"
                    initialValues={profile}
                    isSubmitting={isSaving}
                    submitError={mutationError}
                    onSubmit={handleUpdate}
                    onCancel={closeEditMode}
                  />
                </div>
              ) : (
                <Card>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3.5">
                      <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[#102442] text-lg font-black text-aos-yellow shadow-xs dark:border dark:border-[#26262a] dark:bg-[#1a1a1d]">
                        {getProfileInitials(profile.studentName)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="truncate text-base font-extrabold text-aos-navy">
                            {profile.studentName ?? 'Student'}
                          </h2>
                          <Badge variant="primary">{profile.academicYear}</Badge>
                        </div>
                        <p className="mt-0.5 truncate text-xs font-semibold text-aos-text">
                          {profile.department}
                        </p>
                        <p className="truncate text-xs text-aos-muted">{profile.collegeName}</p>
                      </div>
                    </div>

                    <Button size="sm" variant="outline" onClick={openEditMode}>
                      Edit Profile
                    </Button>
                  </div>

                  <dl className="mt-4 grid grid-cols-3 gap-2 border-t border-aos-border pt-3.5 text-center">
                    <div>
                      <dt className="text-[11px] text-aos-muted">Semester</dt>
                      <dd className="mt-0.5 text-xs font-extrabold text-aos-navy">
                        {profile.semester}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-aos-muted">Division</dt>
                      <dd className="mt-0.5 text-xs font-extrabold text-aos-navy">
                        {profile.division}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-aos-muted">Batch</dt>
                      <dd className="mt-0.5 text-xs font-extrabold text-aos-navy">
                        {profile.batch}
                      </dd>
                    </div>
                  </dl>
                </Card>
              )}

              {/* Academic Summary */}
              <Card>
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs font-bold tracking-wider text-aos-muted uppercase">
                      Academic Overview
                    </p>
                    <p className="mt-1 text-sm font-extrabold text-aos-navy">
                      {profile.semester} • {profile.academicYear}
                    </p>
                    <p className="text-xs text-aos-muted">
                      {MOCK_SUBJECTS.length} subjects • {totalCredits} credits • Goal{' '}
                      {profile.defaultTargetPercentage}%
                    </p>
                  </div>
                  <Badge variant="success">Saved</Badge>
                </div>
              </Card>
            </div>

            <div className="space-y-5">
              {/* Quick Dark Mode Toggle */}
              <Card>
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#102442] text-aos-yellow dark:border dark:border-[#26262a] dark:bg-[#1a1a1d]">
                      <Icon name={theme === 'dark' ? 'moon' : 'sun'} className="h-4.5 w-4.5" />
                    </span>
                    <div>
                      <p className="text-sm font-bold text-aos-navy">Dark Mode</p>
                      <p className="text-xs text-aos-muted">
                        {theme === 'dark' ? 'Dark navy theme enabled' : 'Warm cream theme enabled'}
                      </p>
                    </div>
                  </div>
                  <Switch
                    checked={theme === 'dark'}
                    onChange={toggleTheme}
                    ariaLabel="Toggle dark mode"
                  />
                </div>
              </Card>

              {/* Navigation Links */}
              <Card className="p-3">
                <ProfileLinkRow
                  to={ROUTES.SETTINGS}
                  icon="settings"
                  title="Settings"
                  subtitle="Attendance goals, alerts & appearance"
                />
                <ProfileLinkRow
                  to={ROUTES.BACKUP}
                  icon="shield"
                  title="Backup & Local Storage"
                  subtitle="IndexedDB status & offline export"
                />
                <ProfileLinkRow
                  to={ROUTES.SPLASH}
                  icon="refresh"
                  title="Splash Screen Preview"
                  subtitle="Inspect the mobile launch screen"
                />
              </Card>

              {/* Explicit Reset Profile */}
              <Card className="border-red-300/70 dark:border-red-900/60">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-extrabold text-aos-navy">Reset Student Profile</p>
                    <p className="text-[11px] text-aos-muted">
                      Explicitly clear your saved profile to re-run onboarding.
                    </p>
                  </div>
                  {!confirmReset ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setConfirmReset(true)}
                      className="text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                    >
                      Reset
                    </Button>
                  ) : null}
                </div>

                {confirmReset ? (
                  <div className="mt-3 rounded-xl bg-red-500/10 p-3">
                    <p className="text-xs font-semibold text-red-700 dark:text-red-300">
                      This removes your saved onboarding profile from IndexedDB. Continue?
                    </p>
                    {mutationError ? (
                      <p className="mt-1 text-xs text-red-600 dark:text-red-400">{mutationError}</p>
                    ) : null}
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
                        onClick={handleReset}
                      >
                        {isSaving ? 'Resetting...' : 'Confirm Reset'}
                      </Button>
                    </div>
                  </div>
                ) : null}
              </Card>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
