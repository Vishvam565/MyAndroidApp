import { cn } from '@/utils';

type Tone = 'indigo' | 'blue' | 'success' | 'warning' | 'danger';

interface ProgressBarProps {
  value: number;
  tone?: Tone;
  height?: 'sm' | 'md';
  label?: string;
  className?: string;
}

const FILL_CLASSES: Readonly<Record<Tone, string>> = {
  indigo: 'bg-[#102442] dark:bg-aos-yellow',
  blue: 'bg-aos-yellow',
  success: 'bg-emerald-600 dark:bg-emerald-400',
  warning: 'bg-aos-yellow',
  danger: 'bg-red-600 dark:bg-red-400',
};

export function ProgressBar({
  value,
  tone = 'indigo',
  height = 'md',
  label,
  className,
}: ProgressBarProps) {
  const clamped = Math.min(Math.max(value, 0), 100);

  return (
    <div
      role="progressbar"
      aria-label={label ?? 'Progress'}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped)}
      className={cn(
        'w-full overflow-hidden rounded-full bg-aos-circle',
        height === 'sm' ? 'h-1.5' : 'h-2.5',
        className,
      )}
    >
      <div
        className={cn('h-full rounded-full transition-all duration-300', FILL_CLASSES[tone])}
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}
