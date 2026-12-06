import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';

import { ROUTES } from '@/constants';
import { AppShell, OnboardingLayout } from '@/layouts';
import {
  AttendancePage,
  BackupPage,
  DashboardPage,
  NotFoundPage,
  OnboardingPage,
  ReportsPage,
  TimetablePage,
} from '@/pages';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<AppShell />}>
          <Route path={ROUTES.DASHBOARD} element={<DashboardPage />} />
          <Route path={ROUTES.TIMETABLE} element={<TimetablePage />} />
          <Route path={ROUTES.ATTENDANCE} element={<AttendancePage />} />
          <Route path={ROUTES.REPORTS} element={<ReportsPage />} />
          <Route path={ROUTES.BACKUP} element={<BackupPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>

        <Route element={<OnboardingLayout />}>
          <Route path={ROUTES.ONBOARDING} element={<OnboardingPage />} />
        </Route>

        <Route path="/home" element={<Navigate to={ROUTES.DASHBOARD} replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
