import type { AttendanceMetrics } from '@/utils';
import { cn } from '@/utils';

interface TheoryPracticalComparisonChartProps {
  theory: AttendanceMetrics;
  practical: AttendanceMetrics;
  threshold: number;
}

export function TheoryPracticalComparisonChart({
  theory,
  practical,
  threshold,
}: TheoryPracticalComparisonChartProps) {
  const rows = [
    {
      label: 'Theory',
      metrics: theory,
      barClass: 'bg-[#102442] dark:bg-aos-navy',
      badgeClass: 'text-aos-navy',
    },
    {
      label: 'Practical',
      metrics: practical,
      barClass: 'bg-aos-yellow',
      badgeClass: 'text-aos-navy',
    },
  ] as const;

  return (
    <div className="space-y-3.5">
      <div className="grid grid-cols-2 gap-3">
        {rows.map((row) => {
          const pct = row.metrics.hasEligibleSessions ? row.metrics.percentage : 0;
          const heightPct = row.metrics.hasEligibleSessions ? Math.max(10, pct) : 6;

          return (
            <div
              key={row.label}
              className="flex flex-col items-center rounded-2xl border border-aos-border bg-aos-bg/65 p-3.5"
            >
              <span
                className={cn('text-xs font-extrabold uppercase tracking-wide', row.badgeClass)}
              >
                {row.label}
              </span>
              <span className="mt-1 text-lg font-black text-aos-navy">
                {row.metrics.hasEligibleSessions ? `${pct.toFixed(1)}%` : '—'}
              </span>

              <div className="relative mt-2.5 flex h-24 w-14 items-end justify-center overflow-hidden rounded-xl bg-aos-circle p-1.5">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 border-t-2 border-dashed border-aos-yellow"
                  style={{ bottom: `${Math.min(100, Math.max(0, threshold))}%` }}
                />
                <div
                  className={cn(
                    'w-full rounded-lg transition-all duration-300',
                    row.metrics.hasEligibleSessions ? row.barClass : 'bg-aos-border',
                  )}
                  style={{ height: `${heightPct}%` }}
                />
              </div>

              <p className="mt-2 text-center text-[11px] font-medium text-aos-muted">
                {row.metrics.presentCount}P • {row.metrics.absentCount}A (
                {row.metrics.totalEligibleSessions} counted)
              </p>
            </div>
          );
        })}
      </div>

      <p className="text-center text-[11px] text-aos-muted">
        Dashed line marks {threshold}% threshold • Cancelled &amp; unmarked sessions excluded
      </p>
    </div>
  );
}
