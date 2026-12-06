import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

import { Icon } from './ui';

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  backTo?: string;
  backLabel?: string;
  action?: ReactNode;
}

export function PageHeader({
  title,
  subtitle,
  backTo,
  backLabel = 'Back',
  action,
}: PageHeaderProps) {
  return (
    <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        {backTo ? (
          <Link
            to={backTo}
            className="mb-1.5 inline-flex items-center gap-1 text-xs font-bold text-aos-muted transition-colors hover:text-aos-navy"
          >
            <Icon name="chevron-left" className="h-4 w-4 text-aos-yellow" />
            <span>{backLabel}</span>
          </Link>
        ) : null}
        <h1 className="truncate text-2xl font-extrabold tracking-tight text-aos-navy sm:text-3xl">
          {title}
        </h1>
        {subtitle ? <p className="mt-1 text-sm text-aos-muted">{subtitle}</p> : null}
      </div>
      {action ? <div className="w-full max-w-full sm:w-auto sm:shrink-0">{action}</div> : null}
    </header>
  );
}
