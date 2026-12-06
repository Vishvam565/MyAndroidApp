import { NavLink } from 'react-router-dom';

import { PRIMARY_NAV_ITEMS } from '@/constants';
import type { NavIconName } from '@/types';
import { cn } from '@/utils';

import { Icon, type IconName } from './ui';

const NAV_ICON_MAP: Readonly<Record<NavIconName, IconName>> = {
  dashboard: 'home',
  timetable: 'calendar',
  attendance: 'check-circle',
  reports: 'chart',
  profile: 'user',
};

export function BottomNav() {
  return (
    <nav
      aria-label="Primary navigation"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-30 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] md:hidden"
    >
      <div className="mx-auto max-w-md px-3">
        <div className="pointer-events-auto grid grid-cols-5 rounded-full border border-aos-border bg-aos-surface/95 p-1.5 shadow-[0_12px_32px_rgba(16,36,66,0.14)] backdrop-blur-md">
          {PRIMARY_NAV_ITEMS.map((item) => (
            <NavLink
              key={item.path}
              to={item.path}
              end={item.path === '/'}
              className={({ isActive }) =>
                cn(
                  'flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-full px-1 py-1.5 text-[11px] font-bold transition-all duration-200 active:scale-95',
                  isActive
                    ? 'bg-aos-yellow text-[#102442] shadow-xs dark:text-[#000000]'
                    : 'text-aos-muted hover:bg-aos-surface-soft hover:text-aos-navy',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <Icon
                    name={NAV_ICON_MAP[item.icon]}
                    className={cn(
                      'h-4.5 w-4.5 transition-transform duration-200',
                      isActive && 'scale-105',
                    )}
                  />
                  <span>{item.label}</span>
                </>
              )}
            </NavLink>
          ))}
        </div>
      </div>
    </nav>
  );
}
