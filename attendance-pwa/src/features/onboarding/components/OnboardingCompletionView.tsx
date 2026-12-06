import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { Badge, Button, Card, Icon } from '@/components';
import { ROUTES } from '@/constants';
import type { StudentProfile } from '@/types';

interface OnboardingCompletionViewProps {
  profile: StudentProfile;
}

export function OnboardingCompletionView({ profile }: OnboardingCompletionViewProps) {
  const navigate = useNavigate();
  const [secondsLeft, setSecondsLeft] = useState(2);

  useEffect(() => {
    const countdown = window.setInterval(() => {
      setSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);

    const redirectTimer = window.setTimeout(() => {
      navigate(ROUTES.DASHBOARD, { replace: true });
    }, 1800);

    return () => {
      window.clearInterval(countdown);
      window.clearTimeout(redirectTimer);
    };
  }, [navigate]);

  return (
    <Card className="p-6 text-center">
      <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
        <Icon name="check-circle" className="h-9 w-9" />
      </div>

      <div className="mt-4">
        <Badge variant="success">Profile Saved Offline</Badge>
        <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-aos-navy">
          Onboarding Complete!
        </h1>
        <p className="mt-1.5 text-sm text-aos-muted">
          {profile.studentName
            ? `Welcome, ${profile.studentName}. Your academic profile is saved locally.`
            : 'Your academic profile is saved locally on this device.'}
        </p>
      </div>

      <dl className="mt-6 space-y-2 rounded-2xl border border-aos-border bg-aos-bg/70 p-4 text-left text-xs">
        <div className="flex justify-between gap-3">
          <dt className="text-aos-muted">College</dt>
          <dd className="text-right font-bold text-aos-navy">{profile.collegeName}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-aos-muted">Branch / Dept</dt>
          <dd className="text-right font-bold text-aos-navy">{profile.department}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-aos-muted">Class</dt>
          <dd className="text-right font-bold text-aos-navy">
            {profile.semester} • Div {profile.division} • Batch {profile.batch}
          </dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-aos-muted">Academic Year</dt>
          <dd className="text-right font-extrabold text-aos-navy">{profile.academicYear}</dd>
        </div>
      </dl>

      <div className="mt-6 space-y-2">
        <Button fullWidth size="lg" onClick={() => navigate(ROUTES.DASHBOARD, { replace: true })}>
          Go to Dashboard
        </Button>
        <p className="text-xs text-aos-muted">
          Redirecting automatically{secondsLeft > 0 ? ` in ${secondsLeft}s...` : '...'}
        </p>
      </div>
    </Card>
  );
}
