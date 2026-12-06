import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import {
  AttendanceChart,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Icon,
  LoadingState,
  ProgressBar,
  ProgressRing,
  SegmentedControl,
  SubjectAttendanceBarChart,
  TheoryPracticalComparisonChart,
  ViewStateToolbar,
  type SegmentOption,
  type UIViewState,
  type WeeklyTrendPoint,
} from '@/components';
import { DEFAULT_ATTENDANCE_TARGET, ROUTES, getSubjectDetailRoute } from '@/constants';
import { useActiveTimetable, useStudentProfile } from '@/hooks';
import { getEffectiveSessionStatus } from '@/services';
import {
  buildAttendanceWarnings,
  buildDailySchedule,
  buildEngineSessionsFromSchedule,
  calculateAttendanceMetrics,
  calculateOverallAttendanceReport,
  cn,
  formatDisplayDate,
  getTodayISODate,
  shiftISODate,
} from '@/utils';

type ChartTab = 'subjects' | 'trend' | 'comparison';

const CHART_TABS: readonly SegmentOption<ChartTab>[] = [
  { value: 'subjects', label: 'Subjects' },
  { value: 'trend', label: 'Trend' },
  { value: 'comparison', label: 'Theory vs Lab' },
];

export function DashboardView() {
  const navigate = useNavigate();
  const [viewState, setViewState] = useState<UIViewState>('ready');
  const [chartTab, setChartTab] = useState<ChartTab>('subjects');

  const { profile } = useStudentProfile();
  const {
    semester,
    subjects,
    slots,
    holidays,
    exceptions,
    attendanceRecords,
    isLoading,
    error,
    hasConfirmedTimetable,
  } = useActiveTimetable();

  const threshold = profile?.defaultTargetPercentage ?? DEFAULT_ATTENDANCE_TARGET;
  const firstName = profile?.studentName?.split(' ')[0] ?? 'Student';
  const academicContext = profile
    ? `${profile.semester} • ${profile.department}`
    : 'Semester Overview';

  const todayISO = getTodayISODate();

  const engineSessions = useMemo(() => {
    if (!hasConfirmedTimetable) return [];
    return buildEngineSessionsFromSchedule({
      attendanceRecords,
      slots,
      subjects,
      holidays,
      exceptions,
      anchorDateISO: todayISO,
      lookbackDays: 7,
      semesterStartDate: semester?.startDate,
    });
  }, [
    attendanceRecords,
    exceptions,
    hasConfirmedTimetable,
    holidays,
    semester?.startDate,
    slots,
    subjects,
    todayISO,
  ]);

  const report = useMemo(
    () =>
      calculateOverallAttendanceReport({
        sessions: engineSessions,
        subjects,
        defaultTargetPercentage: threshold,
      }),
    [engineSessions, subjects, threshold],
  );

  const warnings = useMemo(() => buildAttendanceWarnings(report, threshold), [report, threshold]);

  const dailySummary = useMemo(
    () =>
      buildDailySchedule({
        slots,
        subjects,
        holidays,
        exceptions,
        attendanceRecords,
        filters: {
          division: profile?.division,
          batch: profile?.batch,
        },
      }),
    [attendanceRecords, exceptions, holidays, profile?.batch, profile?.division, slots, subjects],
  );

  const todayRecords = useMemo(
    () => attendanceRecords.filter((rec) => rec.date === todayISO),
    [attendanceRecords, todayISO],
  );

  const weeklyTrend = useMemo<WeeklyTrendPoint[]>(() => {
    const weeks: WeeklyTrendPoint[] = [];
    for (let w = 5; w >= 0; w -= 1) {
      const endDate = shiftISODate(todayISO, -w * 7);
      const startDate = shiftISODate(endDate, -6);
      const weekMetrics = calculateAttendanceMetrics(engineSessions, {
        targetPercentage: threshold,
        filter: { startDate, endDate },
      });
      weeks.push({
        label: `W${6 - w}`,
        percentage: Math.round(weekMetrics.percentage),
        attended: weekMetrics.presentCount,
        total: weekMetrics.totalEligibleSessions,
      });
    }
    return weeks;
  }, [engineSessions, threshold, todayISO]);

  const upcomingCount = dailySummary.upcomingClasses.length + (dailySummary.currentClass ? 1 : 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ViewStateToolbar state={viewState} onChange={setViewState} />
        <Link to={ROUTES.SETTINGS}>
          <Button variant="outline" size="sm">
            Goal {threshold}%
          </Button>
        </Link>
      </div>

      {viewState === 'loading' || (viewState === 'ready' && isLoading) ? <LoadingState /> : null}

      {viewState === 'empty' ? (
        <EmptyState
          icon="sparkles"
          title="No classes scheduled yet"
          description="Import and verify your college timetable to start tracking attendance."
          actionLabel="Restore Dashboard"
          onAction={() => setViewState('ready')}
        />
      ) : null}

      {viewState === 'error' || (viewState === 'ready' && error) ? (
        <ErrorState
          title="Could not refresh dashboard"
          description={error ?? 'Sample error preview state. Tap Try Again to return.'}
          onRetry={() => setViewState('ready')}
        />
      ) : null}

      {viewState === 'ready' && !isLoading && !error && !hasConfirmedTimetable ? (
        <EmptyState
          icon="sparkles"
          title="Verify your timetable to begin"
          description="Upload a timetable PDF or image, review extracted slots, and confirm to unlock live attendance analytics."
          actionLabel="Upload Timetable"
          onAction={() => navigate(ROUTES.TIMETABLE_UPLOAD)}
        />
      ) : null}

      {viewState === 'ready' && !isLoading && !error && hasConfirmedTimetable ? (
        <>
          {/* Aldervik-Inspired Hero + Attendance Summary */}
          <section className="aos-hero">
            <div className="aos-hero-content">
              <p className="aos-eyebrow">
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-aos-yellow" />
                <span>
                  {formatDisplayDate()} • {academicContext}
                </span>
              </p>

              <h1>
                Stay on track, <span className="aos-highlight">{firstName}.</span>
              </h1>

              <p className="aos-description">
                {!report.overall.hasEligibleSessions
                  ? 'Mark your first class to compute live Theory, Practical, and Overall attendance from your verified timetable.'
                  : report.overall.isOnTrack
                    ? `Safe buffer: you can miss up to ${report.overall.safeBunks} more classes and stay above your ${threshold}% goal.`
                    : `Attend next ${report.overall.classesNeededToRecover} classes to recover to ${threshold}%.`}
              </p>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <Link to={ROUTES.ATTENDANCE}>
                  <Button size="lg">Mark Attendance</Button>
                </Link>
                <Link
                  to={ROUTES.TIMETABLE}
                  className="text-sm font-extrabold text-aos-navy underline decoration-aos-yellow decoration-2 underline-offset-4 transition-colors hover:opacity-80"
                >
                  View Timetable
                </Link>
              </div>
            </div>

            <div className="aos-hero-visual">
              <div className="aos-summary-card">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge variant="primary">Overall Attendance</Badge>
                  <Badge variant="neutral">{report.overall.totalEligibleSessions} counted</Badge>
                </div>

                <div className="mt-4 flex items-center justify-between gap-4">
                  <div>
                    <p className="aos-percentage">
                      {report.overall.hasEligibleSessions
                        ? `${report.overall.percentage.toFixed(1)}%`
                        : '—'}
                    </p>
                    <p className="mt-2 text-xs font-semibold text-aos-muted">
                      ({report.overall.presentCount}/{report.overall.totalEligibleSessions}{' '}
                      eligible)
                    </p>
                    <p className="mt-1 text-[11px] font-bold text-aos-navy">Goal {threshold}%</p>
                  </div>

                  <ProgressRing
                    value={report.overall.hasEligibleSessions ? report.overall.percentage : 0}
                    size={88}
                    strokeWidth={8}
                    tone={
                      !report.overall.hasEligibleSessions
                        ? 'indigo'
                        : report.overall.isOnTrack
                          ? 'success'
                          : 'danger'
                    }
                    label={
                      report.overall.hasEligibleSessions
                        ? `${Math.round(report.overall.percentage)}%`
                        : '—'
                    }
                    sublabel={`Goal ${threshold}%`}
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Dark Navy Feature Strip: Live Session Breakdown */}
          <section aria-label="Session counts summary" className="aos-feature-strip">
            <div className="aos-feature">
              <Icon name="check-circle" className="aos-feature-icon h-5 w-5" />
              <span className="text-sm">
                Present <strong className="ml-1 text-base">{report.overall.presentCount}</strong>
              </span>
            </div>
            <div className="aos-feature">
              <Icon name="alert" className="aos-feature-icon h-5 w-5" />
              <span className="text-sm">
                Absent <strong className="ml-1 text-base">{report.overall.absentCount}</strong>
              </span>
            </div>
            <div className="aos-feature">
              <Icon name="calendar" className="aos-feature-icon h-5 w-5" />
              <span className="text-sm">
                Cancelled{' '}
                <strong className="ml-1 text-base">{report.overall.cancelledCount}</strong>
              </span>
            </div>
            <Link
              to={ROUTES.ATTENDANCE}
              className="aos-feature transition-opacity hover:opacity-85"
            >
              <Icon name="clock" className="aos-feature-icon h-5 w-5" />
              <span className="text-sm underline decoration-aos-yellow/70 underline-offset-4">
                Pending <strong className="ml-1 text-base">{report.overall.pendingCount}</strong>
              </span>
            </Link>
          </section>

          {/* Theory vs Practical Split */}
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <Card>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-[#102442] text-aos-yellow dark:border dark:border-[#26262a] dark:bg-[#1a1a1d]">
                    <Icon name="book" className="h-5 w-5" />
                  </span>
                  <div>
                    <h2 className="text-sm font-extrabold text-aos-navy">Theory Attendance</h2>
                    <p className="text-xs text-aos-muted">
                      {report.theory.presentCount}/{report.theory.totalEligibleSessions} counted
                    </p>
                  </div>
                </div>
                <Badge variant={report.theory.isOnTrack ? 'success' : 'danger'}>
                  {report.theory.hasEligibleSessions
                    ? `${report.theory.percentage.toFixed(1)}%`
                    : '—'}
                </Badge>
              </div>
              <ProgressBar
                value={report.theory.hasEligibleSessions ? report.theory.percentage : 0}
                tone={report.theory.isOnTrack ? 'indigo' : 'danger'}
                height="md"
                label="Theory attendance"
                className="mt-4"
              />
            </Card>

            <Card>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-aos-yellow text-[#102442] dark:text-[#000000]">
                    <Icon name="flask" className="h-5 w-5" />
                  </span>
                  <div>
                    <h2 className="text-sm font-extrabold text-aos-navy">Practical Attendance</h2>
                    <p className="text-xs text-aos-muted">
                      {report.practical.presentCount}/{report.practical.totalEligibleSessions}{' '}
                      counted
                    </p>
                  </div>
                </div>
                <Badge variant={report.practical.isOnTrack ? 'success' : 'danger'}>
                  {report.practical.hasEligibleSessions
                    ? `${report.practical.percentage.toFixed(1)}%`
                    : '—'}
                </Badge>
              </div>
              <ProgressBar
                value={report.practical.hasEligibleSessions ? report.practical.percentage : 0}
                tone={report.practical.isOnTrack ? 'blue' : 'danger'}
                height="md"
                label="Practical attendance"
                className="mt-4"
              />
            </Card>
          </div>

          {/* Threshold Warnings with Counted Sessions & Why-Low Explanation */}
          {warnings.length > 0 ? (
            <Card className="border-red-300/80 bg-red-50/75 dark:border-red-500/35 dark:bg-red-950/25">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-red-600/12 text-red-700 dark:bg-red-500/20 dark:text-red-300">
                    <Icon name="alert" className="h-4.5 w-4.5" />
                  </span>
                  <div>
                    <h2 className="text-base font-extrabold text-aos-navy">
                      Low Attendance Warnings
                    </h2>
                    <p className="text-xs text-aos-muted">
                      Below {threshold}% threshold • Cancelled &amp; unmarked excluded
                    </p>
                  </div>
                </div>
                <Badge variant="danger">{warnings.length} Alert(s)</Badge>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
                {warnings.map((warn) => (
                  <div
                    key={warn.id}
                    className="rounded-2xl border border-red-200/80 bg-aos-surface p-3.5 shadow-xs dark:border-red-500/25"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-xs font-extrabold text-aos-navy">{warn.label}</p>
                      <div className="flex items-center gap-1.5">
                        <Badge variant="neutral">{warn.countedSessions} counted</Badge>
                        <Badge variant="danger">{warn.percentage.toFixed(1)}%</Badge>
                      </div>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-aos-text">{warn.explanation}</p>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-red-700 dark:text-red-400">
                        {warn.recoveryHint}
                      </p>
                      {warn.subjectId ? (
                        <Link
                          to={getSubjectDetailRoute(warn.subjectId)}
                          className="shrink-0 text-xs font-extrabold text-aos-navy underline decoration-aos-yellow decoration-2 underline-offset-4"
                        >
                          Details →
                        </Link>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          ) : null}

          {/* Analytics + Today's Classes Split on Desktop */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Charts Suite: Subject Bar Chart, Trend Chart, Theory vs Practical Comparison */}
            <Card className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-extrabold text-aos-navy">Attendance Analytics</h2>
                  <p className="text-xs text-aos-muted">
                    Subject bars, 6-week trend &amp; Theory vs Practical
                  </p>
                </div>
                <Link
                  to={ROUTES.REPORTS}
                  className="text-xs font-extrabold text-aos-navy underline decoration-aos-yellow decoration-2 underline-offset-4"
                >
                  Full Report
                </Link>
              </div>

              <SegmentedControl
                options={CHART_TABS}
                value={chartTab}
                onChange={setChartTab}
                ariaLabel="Dashboard charts"
              />

              {chartTab === 'subjects' ? (
                <SubjectAttendanceBarChart subjects={report.subjects} threshold={threshold} />
              ) : null}
              {chartTab === 'trend' ? (
                <AttendanceChart data={weeklyTrend} targetPercentage={threshold} />
              ) : null}
              {chartTab === 'comparison' ? (
                <TheoryPracticalComparisonChart
                  theory={report.theory}
                  practical={report.practical}
                  threshold={threshold}
                />
              ) : null}
            </Card>

            {/* Today's Classes & Upcoming Classes */}
            <Card>
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-extrabold text-aos-navy">
                    Today&apos;s &amp; Upcoming Classes
                  </h2>
                  <p className="text-xs text-aos-muted">
                    {dailySummary.classes.length} today • {upcomingCount} upcoming/live
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <Link
                    to={ROUTES.SCHEDULE}
                    className="text-xs font-bold text-aos-muted hover:text-aos-navy"
                  >
                    Schedule
                  </Link>
                  <Link
                    to={ROUTES.ATTENDANCE}
                    className="text-xs font-extrabold text-aos-navy underline decoration-aos-yellow decoration-2 underline-offset-4"
                  >
                    Mark
                  </Link>
                </div>
              </div>

              {dailySummary.holiday ? (
                <p className="mt-4 rounded-xl bg-aos-yellow/15 px-3 py-2.5 text-xs font-bold text-aos-navy">
                  Holiday: {dailySummary.holiday.title} — no classes today.
                </p>
              ) : dailySummary.classes.length === 0 ? (
                <p className="mt-4 rounded-xl border border-dashed border-aos-border px-4 py-6 text-center text-xs font-medium text-aos-muted">
                  No classes scheduled on {dailySummary.dayLabel}.
                </p>
              ) : (
                <div className="mt-4 space-y-2.5">
                  {dailySummary.classes.map((cls) => {
                    const mark = getEffectiveSessionStatus(cls, todayRecords);
                    return (
                      <Link
                        key={cls.id}
                        to={getSubjectDetailRoute(cls.subjectId)}
                        className={cn(
                          'flex items-center justify-between gap-3 rounded-2xl border p-3 transition-all',
                          cls.status === 'current'
                            ? 'border-aos-yellow bg-aos-yellow/10'
                            : 'border-aos-border bg-aos-bg/60 hover:border-aos-yellow',
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span
                            className="h-9 w-1.5 shrink-0 rounded-full"
                            style={{ backgroundColor: cls.accentColor }}
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <p className="truncate text-sm font-bold text-aos-navy">
                                {cls.subjectName}
                              </p>
                              <Badge variant={cls.isPractical ? 'primary' : 'neutral'}>
                                {cls.isPractical ? 'Practical' : 'Theory'}
                              </Badge>
                            </div>
                            <p className="mt-0.5 text-xs text-aos-muted">
                              {cls.startTime} – {cls.endTime}
                              {cls.room ? ` • ${cls.room}` : ''}
                            </p>
                          </div>
                        </div>

                        <Badge
                          variant={
                            mark === 'PRESENT'
                              ? 'success'
                              : mark === 'ABSENT'
                                ? 'danger'
                                : mark === 'CANCELLED'
                                  ? 'neutral'
                                  : cls.status === 'current'
                                    ? 'primary'
                                    : cls.status === 'upcoming'
                                      ? 'secondary'
                                      : 'warning'
                          }
                        >
                          {mark !== 'NOT_MARKED'
                            ? mark === 'PRESENT'
                              ? 'Present'
                              : mark === 'ABSENT'
                                ? 'Absent'
                                : 'Cancelled'
                            : cls.status === 'current'
                              ? 'Now'
                              : cls.status === 'upcoming'
                                ? 'Upcoming'
                                : 'Pending'}
                        </Badge>
                      </Link>
                    );
                  })}
                </div>
              )}
            </Card>
          </div>

          {/* Subject-wise Attendance Grid */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold text-aos-navy">Subject-wise Attendance</h2>
              <span className="text-xs font-bold text-aos-muted">Threshold {threshold}%</span>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {report.subjects.map((item) => {
                const subThreshold = item.targetPercentage || threshold;
                const tone = !item.overall.hasEligibleSessions
                  ? 'neutral'
                  : item.overall.percentage >= subThreshold
                    ? 'success'
                    : item.overall.percentage >= subThreshold - 7
                      ? 'warning'
                      : 'danger';

                return (
                  <Link
                    key={item.subjectId}
                    to={getSubjectDetailRoute(item.subjectId)}
                    className="aos-card block hover:border-aos-yellow"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-[11px] font-extrabold tracking-widest text-aos-muted uppercase">
                          {item.subjectCode}
                        </span>
                        <h3 className="mt-0.5 truncate text-base font-extrabold text-aos-navy">
                          {item.subjectName}
                        </h3>
                        <p className="mt-1 text-xs text-aos-muted">
                          {item.overall.presentCount}/{item.overall.totalEligibleSessions} counted •
                          Theory{' '}
                          {item.theory.hasEligibleSessions
                            ? `${item.theory.percentage.toFixed(0)}%`
                            : '—'}{' '}
                          • Lab{' '}
                          {item.practical.hasEligibleSessions
                            ? `${item.practical.percentage.toFixed(0)}%`
                            : '—'}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <Badge variant={tone}>
                          {item.overall.hasEligibleSessions
                            ? `${item.overall.percentage.toFixed(0)}%`
                            : '—'}
                        </Badge>
                        <Icon name="chevron-right" className="h-4 w-4 text-aos-muted" />
                      </div>
                    </div>
                    <ProgressBar
                      value={item.overall.hasEligibleSessions ? item.overall.percentage : 0}
                      tone={tone === 'neutral' ? 'indigo' : tone}
                      height="sm"
                      label={`${item.subjectName} attendance`}
                      className="mt-4"
                    />
                  </Link>
                );
              })}
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
