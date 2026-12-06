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
  PageHeader,
  ProgressBar,
  ViewStateToolbar,
  type UIViewState,
  type WeeklyTrendPoint,
} from '@/components';
import { ROUTES, getSubjectDetailRoute } from '@/constants';
import { useActiveTimetable, useStudentProfile } from '@/hooks';
import {
  buildAttendanceReportPayload,
  buildReportFilename,
  exportOrShareReportFile,
  type ReportRangePreset,
  type ReportType,
} from '@/services';
import {
  buildEngineSessionsFromSchedule,
  calculateAttendanceMetrics,
  cn,
  getTodayISODate,
  shiftISODate,
} from '@/utils';

const REPORT_TYPES: readonly { id: ReportType; label: string }[] = [
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'subject', label: 'Subject-Wise' },
  { id: 'theory', label: 'Theory' },
  { id: 'practical', label: 'Practical' },
  { id: 'custom', label: 'Custom' },
];

const RANGE_PRESETS: readonly { id: ReportRangePreset; label: string }[] = [
  { id: 'all', label: 'All Term' },
  { id: '7d', label: '7 Days' },
  { id: '30d', label: '30 Days' },
  { id: 'custom', label: 'Custom' },
];

function shiftMonthISO(monthISO: string, deltaMonths: number): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthISO);
  if (!match) return getTodayISODate().slice(0, 7);
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1 + deltaMonths;
  const shifted = new Date(year, monthIdx, 1);
  return `${shifted.getFullYear()}-${String(shifted.getMonth() + 1).padStart(2, '0')}`;
}

export function ReportsView() {
  const navigate = useNavigate();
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

  const todayISO = getTodayISODate();
  const [reportType, setReportType] = useState<ReportType>('weekly');
  const [anchorDateISO, setAnchorDateISO] = useState<string>(todayISO);
  const [monthISO, setMonthISO] = useState<string>(() => todayISO.slice(0, 7));
  const [rangePreset, setRangePreset] = useState<ReportRangePreset>('all');
  const [customStartDate, setCustomStartDate] = useState<string>(() => shiftISODate(todayISO, -30));
  const [customEndDate, setCustomEndDate] = useState<string>(todayISO);
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('ALL');

  const [viewState, setViewState] = useState<UIViewState>('ready');
  const [isExporting, setIsExporting] = useState<'pdf' | 'csv' | 'share' | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const report = useMemo(
    () =>
      buildAttendanceReportPayload({
        config: {
          reportType,
          anchorDateISO,
          monthISO,
          rangePreset,
          startDate: customStartDate,
          endDate: customEndDate,
          subjectId: selectedSubjectId,
          semesterStartDate: semester?.startDate,
        },
        profile,
        subjects,
        slots,
        holidays,
        exceptions,
        attendanceRecords,
        semesterStartDate: semester?.startDate,
        todayISO,
      }),
    [
      anchorDateISO,
      attendanceRecords,
      customEndDate,
      customStartDate,
      exceptions,
      holidays,
      monthISO,
      profile,
      rangePreset,
      reportType,
      selectedSubjectId,
      semester?.startDate,
      slots,
      subjects,
      todayISO,
    ],
  );

  const trendSessions = useMemo(() => {
    if (!hasConfirmedTimetable) return [];
    return buildEngineSessionsFromSchedule({
      attendanceRecords,
      slots,
      subjects,
      holidays,
      exceptions,
      anchorDateISO: todayISO,
      lookbackDays: 42,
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

  const targetGoal = report.student.targetPercentage;
  const activeMetrics = report.activeMetrics;
  const pdfFilename = useMemo(() => buildReportFilename(report, 'pdf'), [report]);
  const csvFilename = useMemo(() => buildReportFilename(report, 'csv'), [report]);

  const weeklyTrend = useMemo<WeeklyTrendPoint[]>(() => {
    const weeks: WeeklyTrendPoint[] = [];
    for (let w = 5; w >= 0; w -= 1) {
      const endDate = shiftISODate(todayISO, -w * 7);
      const startDate = shiftISODate(endDate, -6);
      const weekMetrics = calculateAttendanceMetrics(trendSessions, {
        targetPercentage: targetGoal,
        filter: {
          startDate,
          endDate,
          category: report.period.category,
          subjectId: report.period.subjectId,
        },
      });
      weeks.push({
        label: `W${6 - w}`,
        percentage: Math.round(weekMetrics.percentage),
        attended: weekMetrics.presentCount,
        total: weekMetrics.totalEligibleSessions,
      });
    }
    return weeks;
  }, [report.period.category, report.period.subjectId, targetGoal, todayISO, trendSessions]);

  const handleExport = async (format: 'pdf' | 'csv', preferShare = false) => {
    if (!report.period.isValidDateRange) {
      setExportError(
        report.period.validationError ?? 'Select a valid date range before exporting.',
      );
      return;
    }

    setExportError(null);
    setExportNotice(null);
    setIsExporting(preferShare ? 'share' : format);

    try {
      const result = await exportOrShareReportFile({
        report,
        format,
        preferShare,
      });

      if (result.outcome === 'shared') {
        setExportNotice(`Shared ${format.toUpperCase()}: ${result.filename}`);
      } else if (result.outcome === 'downloaded') {
        setExportNotice(`Exported offline ${format.toUpperCase()}: ${result.filename}`);
      } else {
        setExportNotice('Share sheet cancelled — you can still download the file directly.');
      }
    } catch (err: unknown) {
      setExportError(err instanceof Error ? err.message : 'Unable to generate export file.');
    } finally {
      setIsExporting(null);
    }
  };

  const usesPresetSelector =
    reportType === 'subject' || reportType === 'theory' || reportType === 'practical';

  return (
    <div className="space-y-5">
      <PageHeader
        title="Reports"
        subtitle="Daily, Weekly, Monthly, Subject, Theory, Practical & Custom exports"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="primary"
              disabled={!hasConfirmedTimetable || isExporting !== null}
              onClick={() => handleExport('pdf', false)}
            >
              <Icon name="download" className="h-4 w-4" />
              {isExporting === 'pdf' ? 'Building PDF...' : 'Export PDF'}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={!hasConfirmedTimetable || isExporting !== null}
              onClick={() => handleExport('csv', false)}
            >
              <Icon name="download" className="h-4 w-4" />
              {isExporting === 'csv' ? 'Building CSV...' : 'Export CSV'}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!hasConfirmedTimetable || isExporting !== null}
              onClick={() => handleExport('pdf', true)}
            >
              <Icon name="upload" className="h-4 w-4" />
              {isExporting === 'share' ? 'Sharing...' : 'Share'}
            </Button>
          </div>
        }
      />

      {exportNotice ? (
        <Card
          role="status"
          className="flex items-center justify-between border-aos-yellow bg-aos-yellow/15 py-3"
        >
          <p className="text-xs font-bold text-aos-navy">{exportNotice}</p>
          <button
            type="button"
            onClick={() => setExportNotice(null)}
            aria-label="Dismiss notice"
            className="text-aos-navy"
          >
            <Icon name="x" className="h-4 w-4" />
          </button>
        </Card>
      ) : null}

      {exportError ? (
        <Card
          role="alert"
          className="flex items-center justify-between border-red-300 bg-red-500/10 py-3"
        >
          <p className="text-xs font-bold text-red-700 dark:text-red-300">{exportError}</p>
          <button
            type="button"
            onClick={() => setExportError(null)}
            aria-label="Dismiss error"
            className="text-red-700 dark:text-red-300"
          >
            <Icon name="x" className="h-4 w-4" />
          </button>
        </Card>
      ) : null}

      <ViewStateToolbar state={viewState} onChange={setViewState} />

      {viewState === 'loading' || (viewState === 'ready' && isLoading) ? (
        <LoadingState message="Calculating attendance report..." />
      ) : null}

      {viewState === 'empty' ? (
        <EmptyState
          icon="chart"
          title="No report data available"
          description="Once attendance logs are recorded, weekly trends and subject reports will appear here."
          actionLabel="Restore View"
          onAction={() => setViewState('ready')}
        />
      ) : null}

      {viewState === 'error' || (viewState === 'ready' && error) ? (
        <ErrorState
          title="Report generation failed"
          description={error ?? 'Sample error preview. Tap Try Again to reload analytics.'}
          onRetry={() => setViewState('ready')}
        />
      ) : null}

      {viewState === 'ready' && !isLoading && !error && !hasConfirmedTimetable ? (
        <EmptyState
          icon="chart"
          title="Verify your timetable first"
          description="Confirm your timetable and mark attendance to generate PDF & CSV reports."
          actionLabel="Upload Timetable"
          onAction={() => navigate(ROUTES.TIMETABLE_UPLOAD)}
        />
      ) : null}

      {viewState === 'ready' && !isLoading && !error && hasConfirmedTimetable ? (
        <>
          {/* 7 Report Type Selector */}
          <Card className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-extrabold tracking-widest text-aos-muted uppercase">
                Report Type
              </h2>
              <Badge variant="primary">{report.period.title}</Badge>
            </div>

            <div role="tablist" aria-label="Report type selector" className="flex flex-wrap gap-2">
              {REPORT_TYPES.map((item) => {
                const selected = reportType === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => {
                      setExportError(null);
                      setReportType(item.id);
                    }}
                    className={cn(
                      'cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-extrabold transition-all active:scale-95',
                      selected
                        ? 'bg-aos-yellow text-[#102442] shadow-xs dark:text-[#000000]'
                        : 'border border-aos-border bg-aos-bg/70 text-aos-muted hover:border-aos-yellow hover:text-aos-navy',
                    )}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </Card>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Contextual Filter Controls */}
            <Card className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold tracking-widest text-aos-muted uppercase">
                  Report Scope &amp; Period
                </span>
                <span className="text-xs font-bold text-aos-navy">{report.period.label}</span>
              </div>

              {reportType === 'daily' ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setAnchorDateISO((d) => shiftISODate(d, -1))}
                    >
                      Prev Day
                    </Button>
                    <input
                      type="date"
                      aria-label="Daily report date"
                      value={anchorDateISO}
                      onChange={(e) => setAnchorDateISO(e.target.value)}
                      className="aos-input min-w-[140px] flex-1 py-2 text-xs"
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setAnchorDateISO((d) => shiftISODate(d, 1))}
                    >
                      Next Day
                    </Button>
                  </div>
                </div>
              ) : null}

              {reportType === 'weekly' ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setAnchorDateISO((d) => shiftISODate(d, -7))}
                    >
                      Prev Week
                    </Button>
                    <input
                      type="date"
                      aria-label="Weekly report reference date"
                      value={anchorDateISO}
                      onChange={(e) => setAnchorDateISO(e.target.value)}
                      className="aos-input min-w-[140px] flex-1 py-2 text-xs"
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setAnchorDateISO((d) => shiftISODate(d, 7))}
                    >
                      Next Week
                    </Button>
                  </div>
                  <p className="text-[11px] text-aos-muted">
                    Covers Monday–Sunday containing {anchorDateISO}.
                  </p>
                </div>
              ) : null}

              {reportType === 'monthly' ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setMonthISO((m) => shiftMonthISO(m, -1))}
                  >
                    Prev Month
                  </Button>
                  <input
                    type="month"
                    aria-label="Monthly report month"
                    value={monthISO}
                    onChange={(e) => setMonthISO(e.target.value)}
                    className="aos-input min-w-[140px] flex-1 py-2 text-xs"
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setMonthISO((m) => shiftMonthISO(m, 1))}
                  >
                    Next Month
                  </Button>
                </div>
              ) : null}

              {reportType === 'subject' ? (
                <label className="block">
                  <span className="text-[11px] font-bold text-aos-muted">Select Subject</span>
                  <select
                    aria-label="Select subject for report"
                    value={selectedSubjectId}
                    onChange={(e) => setSelectedSubjectId(e.target.value)}
                    className="aos-select mt-1 py-2 text-xs"
                  >
                    <option value="ALL">All Verified Subjects</option>
                    {subjects.map((sub) => (
                      <option key={sub.id} value={sub.id}>
                        {sub.code} — {sub.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}

              {usesPresetSelector ? (
                <div className="grid grid-cols-4 gap-2 text-xs">
                  {RANGE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setRangePreset(preset.id)}
                      className={
                        rangePreset === preset.id
                          ? 'rounded-full bg-aos-yellow px-2.5 py-2 text-xs font-extrabold text-[#102442] shadow-xs dark:text-[#000000]'
                          : 'rounded-full border border-aos-border bg-aos-bg/70 px-2.5 py-2 text-xs font-bold text-aos-muted hover:text-aos-navy'
                      }
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              ) : null}

              {reportType === 'custom' || (usesPresetSelector && rangePreset === 'custom') ? (
                <div className="grid grid-cols-2 gap-3 pt-1 text-xs">
                  <label className="block">
                    <span className="text-[11px] font-bold text-aos-muted">Start Date</span>
                    <input
                      type="date"
                      aria-label="Report start date"
                      value={customStartDate}
                      onChange={(e) => setCustomStartDate(e.target.value)}
                      className="aos-input mt-1 py-2 text-xs"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] font-bold text-aos-muted">End Date</span>
                    <input
                      type="date"
                      aria-label="Report end date"
                      value={customEndDate}
                      onChange={(e) => setCustomEndDate(e.target.value)}
                      className="aos-input mt-1 py-2 text-xs"
                    />
                  </label>
                </div>
              ) : null}

              {!report.period.isValidDateRange && report.period.validationError ? (
                <p
                  role="alert"
                  className="rounded-xl bg-red-500/10 px-3 py-2 text-xs font-bold text-red-700 dark:text-red-300"
                >
                  {report.period.validationError}
                </p>
              ) : null}

              {/* Student & Export Metadata Included in Report */}
              <div className="rounded-2xl border border-aos-border bg-aos-bg/65 p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-extrabold text-aos-navy">{report.student.studentName}</span>
                  <span className="text-[11px] font-bold text-aos-muted">
                    Report Date: {report.reportDateISO}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-aos-muted">
                  {report.student.collegeName} • {report.student.department} •{' '}
                  {report.student.semester} (Div {report.student.division} / Batch{' '}
                  {report.student.batch})
                </p>
                <p className="mt-1.5 truncate text-[10px] font-medium text-aos-muted">
                  PDF: <code>{pdfFilename}</code> • CSV: <code>{csvFilename}</code>
                </p>
              </div>
            </Card>

            {/* Attendance Metrics Summary */}
            <Card className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold tracking-wider text-aos-muted uppercase">
                    {report.period.title}
                  </p>
                  <p className="mt-1 text-4xl font-black text-aos-navy">
                    {activeMetrics.hasEligibleSessions
                      ? `${activeMetrics.percentage.toFixed(1)}%`
                      : '—'}
                  </p>
                </div>
                <Badge
                  variant={
                    !activeMetrics.hasEligibleSessions
                      ? 'neutral'
                      : activeMetrics.isOnTrack
                        ? 'success'
                        : 'danger'
                  }
                >
                  {activeMetrics.totalEligibleSessions} Eligible
                </Badge>
              </div>

              <div className="grid grid-cols-4 gap-2 text-center">
                <div className="rounded-xl border border-aos-border bg-emerald-500/10 p-2.5">
                  <p className="text-[10px] font-semibold text-aos-muted">Present</p>
                  <p className="text-base font-black text-emerald-700 dark:text-emerald-300">
                    {activeMetrics.presentCount}
                  </p>
                </div>
                <div className="rounded-xl border border-aos-border bg-red-500/10 p-2.5">
                  <p className="text-[10px] font-semibold text-aos-muted">Absent</p>
                  <p className="text-base font-black text-red-700 dark:text-red-300">
                    {activeMetrics.absentCount}
                  </p>
                </div>
                <div className="rounded-xl border border-aos-border bg-aos-surface-soft p-2.5">
                  <p className="text-[10px] font-semibold text-aos-muted">Cancelled</p>
                  <p className="text-base font-black text-aos-navy">
                    {activeMetrics.cancelledCount}
                  </p>
                </div>
                <div className="rounded-xl border border-aos-border bg-aos-yellow/20 p-2.5">
                  <p className="text-[10px] font-semibold text-aos-muted">Pending</p>
                  <p className="text-base font-black text-aos-navy">{activeMetrics.pendingCount}</p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-aos-border pt-3 text-xs text-aos-muted">
                <span>
                  Theory:{' '}
                  <strong className="text-aos-navy">
                    {report.theory.hasEligibleSessions
                      ? `${report.theory.percentage.toFixed(1)}%`
                      : '—'}
                  </strong>{' '}
                  ({report.theory.presentCount}/{report.theory.totalEligibleSessions})
                </span>
                <span>
                  Practical:{' '}
                  <strong className="text-aos-navy">
                    {report.practical.hasEligibleSessions
                      ? `${report.practical.percentage.toFixed(1)}%`
                      : '—'}
                  </strong>{' '}
                  ({report.practical.presentCount}/{report.practical.totalEligibleSessions})
                </span>
              </div>
            </Card>
          </div>

          <Card>
            <h2 className="text-base font-extrabold text-aos-navy">6-Week Attendance Trend</h2>
            <p className="text-xs text-aos-muted">
              Actual session ratios compared against {targetGoal}% goal
            </p>
            <div className="mt-3">
              <AttendanceChart data={weeklyTrend} targetPercentage={targetGoal} />
            </div>
          </Card>

          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold text-aos-navy">
                Subject Breakdown ({report.subjects.length})
              </h2>
              <span className="text-xs font-bold text-aos-muted">Goal {targetGoal}%</span>
            </div>

            {report.subjects.length === 0 ? (
              <EmptyState
                icon="book"
                title="No matching subjects"
                description="Adjust the date range or subject filter to inspect attendance breakdown."
              />
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {report.subjects.map((item) => {
                  const stats =
                    report.period.category === 'THEORY'
                      ? item.theory
                      : report.period.category === 'PRACTICAL'
                        ? item.practical
                        : item.overall;

                  const tone = !stats.hasEligibleSessions
                    ? 'neutral'
                    : stats.percentage >= item.targetPercentage
                      ? 'success'
                      : stats.percentage >= item.targetPercentage - 7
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
                          <span className="text-[11px] font-extrabold tracking-wider text-aos-muted uppercase">
                            {item.subjectCode}
                          </span>
                          <p className="mt-0.5 truncate text-sm font-extrabold text-aos-navy">
                            {item.subjectName}
                          </p>
                          <p className="mt-0.5 text-xs text-aos-muted">
                            {stats.presentCount}P • {stats.absentCount}A • {stats.cancelledCount}C •{' '}
                            {stats.pendingCount} Pend
                          </p>
                        </div>
                        <Badge variant={tone}>
                          {stats.hasEligibleSessions ? `${stats.percentage.toFixed(1)}%` : '—'}
                        </Badge>
                      </div>
                      <ProgressBar
                        value={stats.hasEligibleSessions ? stats.percentage : 0}
                        tone={tone === 'neutral' ? 'indigo' : tone}
                        height="sm"
                        className="mt-3"
                      />
                    </Link>
                  );
                })}
              </div>
            )}
          </section>

          {/* Filtered Session Details Included in Export */}
          <Card className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-extrabold text-aos-navy">
                  Sessions in Report ({report.sessions.length})
                </h2>
                <p className="text-xs text-aos-muted">
                  Present, Absent, Cancelled &amp; Pending sessions included in PDF export
                </p>
              </div>
            </div>

            {report.sessions.length === 0 ? (
              <p className="rounded-xl border border-dashed border-aos-border px-4 py-6 text-center text-xs font-medium text-aos-muted">
                No sessions recorded or scheduled within {report.period.label}.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                {report.sessions.slice(0, 20).map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-aos-border bg-aos-bg/60 p-3"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-extrabold text-aos-navy">{entry.date}</span>
                        {entry.startTime ? (
                          <span className="text-[11px] text-aos-muted">
                            {entry.startTime}–{entry.endTime}
                          </span>
                        ) : null}
                        <Badge
                          variant={entry.categoryLabel === 'Practical' ? 'primary' : 'neutral'}
                        >
                          {entry.categoryLabel}
                        </Badge>
                      </div>
                      <p className="mt-1 truncate text-xs font-bold text-aos-navy">
                        {entry.subjectCode} • {entry.subjectName}
                      </p>
                    </div>

                    <Badge
                      variant={
                        entry.status === 'PRESENT'
                          ? 'success'
                          : entry.status === 'ABSENT'
                            ? 'danger'
                            : entry.status === 'CANCELLED'
                              ? 'neutral'
                              : 'warning'
                      }
                    >
                      {entry.status === 'NOT_MARKED' ? 'Pending' : entry.status}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </>
      ) : null}
    </div>
  );
}
