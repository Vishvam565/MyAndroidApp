export type NavIconName = 'dashboard' | 'timetable' | 'attendance' | 'reports' | 'profile';

export interface NavItem {
  label: string;
  path: string;
  icon: NavIconName;
}
