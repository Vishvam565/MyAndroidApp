import type { SubjectAttendanceBreakdown } from '@/utils';
import { cn } from '@/utils';

interface SubjectAttendanceBarChartProps {
  subjects: readonly SubjectAttendanceBreakdown[];
  threshold: number;
}

export function SubjectAttendanceBarChart({ subjects, threshold }: SubjectAttendanceBarChartProps) {
  if (subjects.length === 0) {
    return (
      <p className="py-4 text-center text-xs text-aos-muted">No verified subjects found yet.</p>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-[11px] text-aos-muted">
        <span>Counted: Present / (Present + Absent)</span>
        <span className="font-bold text-aos-navy">Threshold: {threshold}%</span>
      </div>

      <div className="space-y-3">
        {subjects.map((sub) => {
          const m = sub.overall;
          const pct = m.hasEligibleSessions ? m.percentage : 0;
          const isSafe = m.hasEligibleSessions && pct >= threshold;
          const isWarn = m.hasEligibleSessions && !isSafe && pct >= threshold - 8;

          return (
            <div key={sub.subjectId} className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="shrink-0 font-extrabold text-aos-navy">{sub.subjectCode}</span>
                  <span className="truncate font-medium text-aos-text">{sub.subjectName}</span>
                </div>
                <span className="shrink-0 font-bold text-aos-navy">
                  {m.hasEligibleSessions
                    ? `${pct.toFixed(0)}% (${m.presentCount}/${m.totalEligibleSessions})`
                    : '— (0 counted)'}
                </span>
              </div>

              <div className="relative h-3 w-full overflow-hidden rounded-full bg-aos-circle">
                <div
                  aria-hidden="true"
                  className="absolute inset-y-0 z-10 w-0.5 bg-aos-yellow"
                  style={{ left: `${Math.min(100, Math.max(0, threshold))}%` }}
                />
                <div
                  className={cn(
                    'h-full rounded-full transition-all duration-300',
                    !m.hasEligibleSessions
                      ? 'bg-aos-border'
                      : isSafe
                        ? 'bg-emerald-600 dark:bg-emerald-400'
                        : isWarn
                          ? 'bg-aos-yellow'
                          : 'bg-red-600 dark:bg-red-400',
                  )}
                  style={{ width: `${m.hasEligibleSessions ? Math.max(4, pct) : 0}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
