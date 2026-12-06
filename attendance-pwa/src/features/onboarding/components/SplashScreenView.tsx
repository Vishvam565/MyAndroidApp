import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import { Button, Icon } from '@/components';
import { APP_NAME, ROUTES } from '@/constants';

export function SplashScreenView() {
  const [progress, setProgress] = useState(35);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setProgress((prev) => (prev >= 100 ? 100 : prev + 25));
    }, 350);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-between overflow-hidden bg-[#102442] px-6 py-12 text-white">
      <div className="h-6" />

      <div className="relative flex flex-col items-center text-center">
        <div className="flex h-20 w-20 items-center justify-center rounded-full bg-aos-yellow text-[#102442] shadow-lg dark:text-[#000000]">
          <Icon name="sparkles" className="h-10 w-10" />
        </div>

        <h1 className="mt-6 text-3xl font-black tracking-[3px] uppercase">{APP_NAME}</h1>
        <p className="mt-2 max-w-xs text-sm text-slate-300">
          Smart Student Attendance &amp; AI Timetable Manager
        </p>

        <div className="mt-8 w-44">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
            <div
              className="h-full rounded-full bg-aos-yellow transition-all duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>
          <p className="mt-2 text-[11px] font-semibold text-slate-300">
            {progress < 100 ? 'Preparing workspace...' : 'Ready offline'}
          </p>
        </div>
      </div>

      <div className="w-full max-w-xs space-y-3">
        <Link to={ROUTES.ONBOARDING} className="block">
          <Button fullWidth size="lg" variant="primary">
            Get Started
          </Button>
        </Link>
        <Link to={ROUTES.DASHBOARD} className="block">
          <Button
            fullWidth
            variant="ghost"
            className="text-slate-200 hover:bg-white/10 hover:text-white"
          >
            Skip to Dashboard
          </Button>
        </Link>
      </div>
    </div>
  );
}
