import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import { ROUTES } from '@/constants';
import { useTheme } from '@/hooks';
import { cn } from '@/utils';

import { Icon, type IconName } from './ui';

interface QuickMenuAction {
  id: string;
  label: string;
  description: string;
  icon: IconName;
  accentClass: string;
  onSelect: () => void;
}

export function FloatingActionMenu() {
  const [openedOnPath, setOpenedOnPath] = useState<string | null>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const { theme, toggleTheme } = useTheme();

  const isOpen = openedOnPath === location.pathname;

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenedOnPath(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  const actions: readonly QuickMenuAction[] = [
    {
      id: 'mark-attendance',
      label: 'Mark Attendance',
      description: "Today's check-in queue",
      icon: 'check-circle',
      accentClass: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
      onSelect: () => {
        setOpenedOnPath(null);
        navigate(ROUTES.ATTENDANCE);
      },
    },
    {
      id: 'upload-timetable',
      label: 'AI Timetable Scan',
      description: 'Upload PDF or photo',
      icon: 'sparkles',
      accentClass: 'bg-aos-yellow/25 text-[#102442] dark:text-aos-yellow',
      onSelect: () => {
        setOpenedOnPath(null);
        navigate(ROUTES.TIMETABLE_UPLOAD);
      },
    },
    {
      id: 'daily-schedule',
      label: 'Daily Schedule',
      description: "View today's timeline",
      icon: 'clock',
      accentClass: 'bg-[#102442]/10 text-[#102442] dark:bg-white/15 dark:text-aos-navy',
      onSelect: () => {
        setOpenedOnPath(null);
        navigate(ROUTES.SCHEDULE);
      },
    },
    {
      id: 'toggle-theme',
      label: theme === 'dark' ? 'Cream Light Mode' : 'Dark Navy Mode',
      description: 'Switch app appearance',
      icon: theme === 'dark' ? 'sun' : 'moon',
      accentClass: 'bg-amber-500/15 text-amber-800 dark:text-aos-yellow',
      onSelect: () => {
        toggleTheme();
        setOpenedOnPath(null);
      },
    },
  ];

  return (
    <>
      {isOpen ? (
        <div
          aria-hidden="true"
          onClick={() => setOpenedOnPath(null)}
          className="animate-glass-backdrop fixed inset-0 z-30 bg-[#102442]/30 backdrop-blur-[2px]"
        />
      ) : null}

      <div className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+5.4rem)] z-40 md:bottom-7">
        <div className="mx-auto flex max-w-6xl flex-col items-end gap-3 px-4 md:px-[5%]">
          {isOpen ? (
            <div
              role="menu"
              aria-label="Quick actions"
              className="animate-glass-menu pointer-events-auto w-64 origin-bottom-right rounded-[20px] border border-aos-border bg-aos-surface p-2 shadow-[0_18px_42px_rgba(16,36,66,0.18)]"
            >
              <div className="px-3 py-1.5">
                <p className="text-[11px] font-extrabold tracking-widest text-aos-muted uppercase">
                  Quick Actions
                </p>
              </div>
              <div className="space-y-1">
                {actions.map((action) => (
                  <button
                    key={action.id}
                    type="button"
                    role="menuitem"
                    onClick={action.onSelect}
                    className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition-all duration-150 hover:bg-aos-bg active:scale-[0.98]"
                  >
                    <span
                      className={cn(
                        'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
                        action.accentClass,
                      )}
                    >
                      <Icon name={action.icon} className="h-4.5 w-4.5" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-bold text-aos-navy">
                        {action.label}
                      </span>
                      <span className="block truncate text-[11px] text-aos-muted">
                        {action.description}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <button
            type="button"
            aria-label={isOpen ? 'Close quick actions menu' : 'Open quick actions menu'}
            aria-expanded={isOpen}
            aria-haspopup="menu"
            onClick={() => setOpenedOnPath(isOpen ? null : location.pathname)}
            className={cn(
              'pointer-events-auto flex h-13 w-13 items-center justify-center rounded-full border-2 border-aos-surface bg-aos-yellow text-[#102442] shadow-[0_10px_26px_rgba(16,36,66,0.22)] transition-all duration-200 hover:scale-105 hover:bg-aos-yellow-hover active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-aos-navy dark:border-[#000000] dark:text-[#000000] dark:shadow-[0_10px_28px_rgba(255,255,255,0.16)]',
              isOpen && 'ring-4 ring-aos-yellow/35',
            )}
          >
            <Icon
              name="plus"
              className={cn('h-6 w-6 transition-transform duration-200', isOpen && 'rotate-45')}
            />
          </button>
        </div>
      </div>
    </>
  );
}
