import type { NavItem } from '@/types';

export const ROUTES = {
  DASHBOARD: '/',
  TIMETABLE: '/timetable',
  ATTENDANCE: '/attendance',
  REPORTS: '/reports',
  BACKUP: '/backup',
  ONBOARDING: '/onboarding',
} as const;

export const PRIMARY_NAV_ITEMS: readonly NavItem[] = [
  { label: 'Home', path: ROUTES.DASHBOARD, icon: 'dashboard' },
  { label: 'Timetable', path: ROUTES.TIMETABLE, icon: 'timetable' },
  { label: 'Mark', path: ROUTES.ATTENDANCE, icon: 'attendance' },
  { label: 'Reports', path: ROUTES.REPORTS, icon: 'reports' },
  { label: 'Backup', path: ROUTES.BACKUP, icon: 'backup' },
] as const;
