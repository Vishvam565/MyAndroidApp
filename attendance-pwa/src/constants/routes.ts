import type { NavItem } from '@/types';

export const ROUTES = {
  SPLASH: '/splash',
  ONBOARDING: '/onboarding',
  DASHBOARD: '/',
  TIMETABLE: '/timetable',
  TIMETABLE_UPLOAD: '/timetable/upload',
  TIMETABLE_VERIFY: '/timetable/verify/:draftId',
  SCHEDULE: '/schedule',
  ATTENDANCE: '/attendance',
  SUBJECT_DETAIL: '/subjects/:subjectId',
  REPORTS: '/reports',
  PROFILE: '/profile',
  SETTINGS: '/settings',
  BACKUP: '/backup',
} as const;

export function getSubjectDetailRoute(subjectId: string): string {
  return `/subjects/${subjectId}`;
}

export function getTimetableVerifyRoute(draftId: string): string {
  return `/timetable/verify/${draftId}`;
}

export const PRIMARY_NAV_ITEMS: readonly NavItem[] = [
  { label: 'Home', path: ROUTES.DASHBOARD, icon: 'dashboard' },
  { label: 'Timetable', path: ROUTES.TIMETABLE, icon: 'timetable' },
  { label: 'Attendance', path: ROUTES.ATTENDANCE, icon: 'attendance' },
  { label: 'Reports', path: ROUTES.REPORTS, icon: 'reports' },
  { label: 'Profile', path: ROUTES.PROFILE, icon: 'profile' },
] as const;
