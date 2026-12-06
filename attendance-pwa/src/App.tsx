import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';

import { ROUTES } from '@/constants';
import { ThemeProvider } from '@/hooks';
import { AppShell, OnboardingLayout, RequireOnboarding } from '@/layouts';
import {
  AttendancePage,
  BackupPage,
  DashboardPage,
  NotFoundPage,
  OnboardingPage,
  ProfilePage,
  ReportsPage,
  SchedulePage,
  SettingsPage,
  SplashPage,
  SubjectDetailPage,
  TimetablePage,
  TimetableUploadPage,
  TimetableVerifyPage,
} from '@/pages';

export function App() {
  return (
    <ThemeProvider>
      <BrowserRouter>
        <Routes>
          <Route path={ROUTES.SPLASH} element={<SplashPage />} />

          <Route element={<OnboardingLayout />}>
            <Route path={ROUTES.ONBOARDING} element={<OnboardingPage />} />
          </Route>

          <Route element={<RequireOnboarding />}>
            <Route element={<AppShell />}>
              <Route path={ROUTES.DASHBOARD} element={<DashboardPage />} />
              <Route path={ROUTES.TIMETABLE} element={<TimetablePage />} />
              <Route path={ROUTES.TIMETABLE_UPLOAD} element={<TimetableUploadPage />} />
              <Route path={ROUTES.TIMETABLE_VERIFY} element={<TimetableVerifyPage />} />
              <Route path={ROUTES.SCHEDULE} element={<SchedulePage />} />
              <Route path={ROUTES.ATTENDANCE} element={<AttendancePage />} />
              <Route path={ROUTES.SUBJECT_DETAIL} element={<SubjectDetailPage />} />
              <Route path={ROUTES.REPORTS} element={<ReportsPage />} />
              <Route path={ROUTES.PROFILE} element={<ProfilePage />} />
              <Route path={ROUTES.SETTINGS} element={<SettingsPage />} />
              <Route path={ROUTES.BACKUP} element={<BackupPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Route>

          <Route path="/home" element={<Navigate to={ROUTES.DASHBOARD} replace />} />
        </Routes>
      </BrowserRouter>
    </ThemeProvider>
  );
}

export default App;
