import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';

import {
  Badge,
  BottomNav,
  FloatingActionMenu,
  Icon,
  OfflineBanner,
  PwaUpdateBanner,
} from '@/components';
import { APP_NAME, PRIMARY_NAV_ITEMS, ROUTES } from '@/constants';
import { useOnlineStatus, useTheme } from '@/hooks';
import { cn } from '@/utils';

export function AppShell() {
  const isOnline = useOnlineStatus();
  const { theme, toggleTheme } = useTheme();
  const location = useLocation();

  return (
    <div className="aos-app relative overflow-x-clip">
      <header className="sticky top-0 z-20 bg-aos-bg/95 pt-[env(safe-area-inset-top)] backdrop-blur-md">
        <div className="aos-navbar mx-auto max-w-7xl">
          <Link
            to={ROUTES.DASHBOARD}
            className="flex items-center gap-2 transition-opacity hover:opacity-85 active:scale-95"
          >
            <span
              aria-hidden="true"
              className="inline-block h-2.5 w-2.5 rounded-full bg-aos-yellow shadow-xs"
            />
            <span className="aos-logo">{APP_NAME}</span>
          </Link>

          <nav aria-label="Desktop navigation" className="aos-nav-links hidden md:flex">
            {PRIMARY_NAV_ITEMS.map((item) => (
              <NavLink
                key={item.path}
                to={item.path}
                end={item.path === '/'}
                className={({ isActive }) => cn(isActive && 'active')}
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            <Badge variant={isOnline ? 'success' : 'warning'}>
              {isOnline ? 'Online' : 'Offline'}
            </Badge>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-aos-border bg-aos-surface text-aos-navy shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-aos-yellow active:scale-95"
            >
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} className="h-4.5 w-4.5" />
            </button>
            <Link
              to={ROUTES.SETTINGS}
              aria-label="Settings"
              className="hidden h-9 w-9 items-center justify-center rounded-full border border-aos-border bg-aos-surface text-aos-navy shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-aos-yellow active:scale-95 lg:flex"
            >
              <Icon name="settings" className="h-4.5 w-4.5" />
            </Link>
          </div>
        </div>
        <OfflineBanner />
        <PwaUpdateBanner />
      </header>

      <main className="mx-auto w-full max-w-6xl px-4 pt-5 pb-28 md:px-[5%] md:pt-8 md:pb-16">
        <div key={location.pathname} className="animate-glass-screen">
          <Outlet />
        </div>
      </main>

      <FloatingActionMenu />
      <BottomNav />
    </div>
  );
}
