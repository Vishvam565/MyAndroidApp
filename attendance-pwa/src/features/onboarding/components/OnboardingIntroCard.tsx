import { Link } from 'react-router-dom';

import { Badge, Button, Card } from '@/components';
import { APP_NAME, DEFAULT_ATTENDANCE_TARGET, ROUTES } from '@/constants';

export function OnboardingIntroCard() {
  return (
    <Card className="p-6">
      <Badge variant="primary">Onboarding Shell</Badge>
      <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-aos-navy">
        Welcome to {APP_NAME}
      </h1>
      <p className="mt-2 text-sm text-aos-muted">
        This onboarding route is ready for student profile setup, semester dates, and default
        attendance threshold configuration ({DEFAULT_ATTENDANCE_TARGET}% default).
      </p>
      <div className="mt-6">
        <Link to={ROUTES.DASHBOARD}>
          <Button fullWidth>Continue to Dashboard</Button>
        </Link>
      </div>
    </Card>
  );
}
