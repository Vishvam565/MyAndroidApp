import { Button } from './Button';
import { Card } from './Card';
import { Icon, type IconName } from './Icon';

export type UIViewState = 'ready' | 'loading' | 'empty' | 'error';

export function LoadingState({
  message = 'Loading schedule & attendance...',
}: {
  message?: string;
}) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label={message}>
      <Card className="animate-pulse space-y-3">
        <div className="h-4 w-28 rounded-full bg-aos-circle" />
        <div className="h-8 w-44 rounded-xl bg-aos-circle" />
        <div className="h-2.5 w-full rounded-full bg-aos-surface-soft" />
      </Card>
      <Card className="animate-pulse space-y-3">
        <div className="flex items-center justify-between">
          <div className="h-4 w-36 rounded-full bg-aos-circle" />
          <div className="h-5 w-14 rounded-full bg-aos-circle" />
        </div>
        <div className="h-14 w-full rounded-xl bg-aos-surface-soft" />
        <div className="h-14 w-full rounded-xl bg-aos-surface-soft" />
      </Card>
      <p className="text-center text-xs text-aos-muted">{message}</p>
    </div>
  );
}

interface EmptyStateProps {
  icon?: IconName;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({
  icon = 'calendar',
  title,
  description,
  actionLabel,
  onAction,
}: EmptyStateProps) {
  return (
    <Card className="flex flex-col items-center px-6 py-10 text-center">
      <div className="flex h-13 w-13 items-center justify-center rounded-full bg-aos-yellow/25 text-[#102442] dark:text-aos-yellow">
        <Icon name={icon} className="h-6 w-6" />
      </div>
      <h2 className="mt-4 text-lg font-extrabold text-aos-navy">{title}</h2>
      <p className="mt-1.5 max-w-sm text-sm text-aos-muted">{description}</p>
      {actionLabel && onAction ? (
        <div className="mt-5">
          <Button size="sm" onClick={onAction}>
            {actionLabel}
          </Button>
        </div>
      ) : null}
    </Card>
  );
}

interface ErrorStateProps {
  title?: string;
  description?: string;
  onRetry?: () => void;
}

export function ErrorState({
  title = 'Unable to load view',
  description = 'Something interrupted loading this section. Your local data remains safe.',
  onRetry,
}: ErrorStateProps) {
  return (
    <Card className="flex flex-col items-center border-red-300/80 px-6 py-10 text-center dark:border-red-900/60">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-red-500/12 text-red-600 dark:text-red-400">
        <Icon name="alert" className="h-6 w-6" />
      </div>
      <h2 className="mt-4 text-lg font-extrabold text-aos-navy">{title}</h2>
      <p className="mt-1.5 max-w-sm text-sm text-aos-muted">{description}</p>
      {onRetry ? (
        <div className="mt-5">
          <Button variant="outline" size="sm" onClick={onRetry}>
            <Icon name="refresh" className="h-4 w-4" />
            Try Again
          </Button>
        </div>
      ) : null}
    </Card>
  );
}

interface ViewStateToolbarProps {
  state: UIViewState;
  onChange: (state: UIViewState) => void;
}

const STATE_MODES: readonly { value: UIViewState; label: string }[] = [
  { value: 'ready', label: 'Data' },
  { value: 'loading', label: 'Loading' },
  { value: 'empty', label: 'Empty' },
  { value: 'error', label: 'Error' },
];

export function ViewStateToolbar({ state, onChange }: ViewStateToolbarProps) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-full border border-aos-border bg-aos-surface px-3.5 py-1.5 text-[11px] shadow-xs">
      <span className="font-bold tracking-wider text-aos-muted uppercase">Preview State</span>
      <div className="flex items-center gap-1">
        {STATE_MODES.map((mode) => (
          <button
            key={mode.value}
            type="button"
            onClick={() => onChange(mode.value)}
            className={
              state === mode.value
                ? 'rounded-full bg-aos-yellow px-2.5 py-0.5 font-extrabold text-[#102442] dark:text-[#000000]'
                : 'rounded-full px-2.5 py-0.5 font-semibold text-aos-muted hover:bg-aos-surface-soft hover:text-aos-navy'
            }
          >
            {mode.label}
          </button>
        ))}
      </div>
    </div>
  );
}
