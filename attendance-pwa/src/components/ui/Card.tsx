import type { ReactNode } from 'react';

import { cn } from '@/utils';

interface CardProps {
  children: ReactNode;
  className?: string;
}

export function Card({ children, className }: CardProps) {
  return (
    <section
      className={cn('rounded-2xl border border-slate-200 bg-white p-4 shadow-xs', className)}
    >
      {children}
    </section>
  );
}
