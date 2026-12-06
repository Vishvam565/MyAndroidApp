import type { ReactNode } from 'react';

import { cn } from '@/utils';

type BadgeVariant = 'neutral' | 'primary' | 'secondary' | 'info' | 'success' | 'warning' | 'danger';

interface BadgeProps {
  children: ReactNode;
  variant?: BadgeVariant;
  className?: string;
}

const VARIANT_CLASSES: Readonly<Record<BadgeVariant, string>> = {
  neutral: 'bg-aos-surface-soft text-aos-text ring-aos-border',
  primary: 'bg-aos-yellow/25 text-[#102442] ring-aos-yellow/55 dark:text-aos-yellow',
  secondary:
    'bg-[#102442]/10 text-[#102442] ring-[#102442]/20 dark:bg-white/10 dark:text-aos-navy dark:ring-white/20',
  info: 'bg-aos-yellow/20 text-[#102442] ring-aos-yellow/45 dark:text-aos-yellow',
  success:
    'bg-emerald-500/12 text-emerald-800 ring-emerald-600/25 dark:bg-emerald-500/20 dark:text-emerald-200 dark:ring-emerald-400/25',
  warning:
    'bg-amber-500/15 text-amber-900 ring-amber-600/30 dark:bg-amber-500/20 dark:text-amber-200 dark:ring-amber-400/25',
  danger:
    'bg-red-500/12 text-red-700 ring-red-600/25 dark:bg-red-500/20 dark:text-red-200 dark:ring-red-400/25',
};

export function Badge({ children, variant = 'neutral', className }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ring-1 ring-inset',
        VARIANT_CLASSES[variant],
        className,
      )}
    >
      {children}
    </span>
  );
}
