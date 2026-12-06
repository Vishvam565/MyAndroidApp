import { cn } from '@/utils';

export interface WeeklyTrendPoint {
  label: string;
  percentage: number;
  attended: number;
  total: number;
}

interface AttendanceChartProps {
  data: readonly WeeklyTrendPoint[];
  targetPercentage?: number;
}

export function AttendanceChart({ data, targetPercentage = 75 }: AttendanceChartProps) {
  return (
    <div className="space-y-3">
      <div className="relative flex h-36 items-end justify-between gap-2 pt-4">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 border-t-2 border-dashed border-aos-yellow"
          style={{ bottom: `${Math.min(Math.max(targetPercentage, 0), 100)}%` }}
        >
          <span className="absolute -top-5 right-0 rounded-full bg-aos-yellow px-2 py-0.5 text-[10px] font-extrabold text-[#102442] dark:text-[#000000]">
            {targetPercentage}% goal
          </span>
        </div>

        {data.map((point) => {
          const isAboveTarget = point.percentage >= targetPercentage;
          const isWarn = point.percentage >= targetPercentage - 8 && !isAboveTarget;
          const barHeight = Math.max(12, Math.min(100, point.percentage));

          return (
            <div key={point.label} className="flex flex-1 flex-col items-center gap-1.5">
              <span className="text-[10px] font-bold text-aos-navy">{point.percentage}%</span>
              <div className="flex h-24 w-full items-end justify-center rounded-xl bg-aos-surface-soft p-1">
                <div
                  title={`${point.label}: ${point.attended}/${point.total} (${point.percentage}%)`}
                  className={cn(
                    'w-full max-w-7 rounded-lg transition-all duration-300',
                    point.total === 0
                      ? 'bg-aos-border'
                      : isAboveTarget
                        ? 'bg-[#102442] dark:bg-emerald-400'
                        : isWarn
                          ? 'bg-aos-yellow'
                          : 'bg-red-600 dark:bg-red-400',
                  )}
                  style={{ height: `${barHeight}%` }}
                />
              </div>
              <span className="text-[11px] font-semibold text-aos-muted">{point.label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
