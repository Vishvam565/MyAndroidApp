import type { HTMLAttributes, ReactNode } from 'react';

import { cn } from '@/utils';

interface CardProps extends HTMLAttributes<HTMLElement> {
  children: ReactNode;
  className?: string;
}

export function Card({ children, className, ...props }: CardProps) {
  return (
    <section className={cn('aos-card', className)} {...props}>
      {children}
    </section>
  );
}
