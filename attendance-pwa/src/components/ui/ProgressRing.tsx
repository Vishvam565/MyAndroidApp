import { cn } from '@/utils';

type RingTone = 'indigo' | 'blue' | 'success' | 'warning' | 'danger';

interface ProgressRingProps {
  value: number;
  size?: number;
  strokeWidth?: number;
  tone?: RingTone;
  label?: string;
  sublabel?: string;
  className?: string;
}

const STROKE_CLASSES: Readonly<Record<RingTone, string>> = {
  indigo: 'stroke-[#102442] dark:stroke-aos-yellow',
  blue: 'stroke-aos-yellow',
  success: 'stroke-emerald-600 dark:stroke-emerald-400',
  warning: 'stroke-aos-yellow',
  danger: 'stroke-red-500 dark:stroke-red-400',
};

export function ProgressRing({
  value,
  size = 96,
  strokeWidth = 9,
  tone = 'indigo',
  label,
  sublabel,
  className,
}: ProgressRingProps) {
  const clamped = Math.min(Math.max(value, 0), 100);
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div
      className={cn('relative inline-flex items-center justify-center', className)}
      style={{ width: size, height: size }}
    >
      <svg className="-rotate-90" width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={strokeWidth}
          className="stroke-aos-circle"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
          className={cn('transition-all duration-500', STROKE_CLASSES[tone])}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-lg font-extrabold tracking-tight text-aos-navy">
          {label ?? `${Math.round(clamped)}%`}
        </span>
        {sublabel ? (
          <span className="text-[10px] font-semibold text-aos-muted">{sublabel}</span>
        ) : null}
      </div>
    </div>
  );
}
