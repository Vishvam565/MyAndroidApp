import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Icon,
  LoadingState,
  PageHeader,
  ProgressBar,
  SegmentedControl,
  type SegmentOption,
} from '@/components';
import { ROUTES, getSubjectDetailRoute } from '@/constants';
import { useActiveTimetable, useStudentProfile } from '@/hooks';
import {
  AttendanceConfirmationRequiredError,
  collectPendingAttendanceSessions,
  editAttendance,
  getEffectiveSessionStatus,
  markAttendance,
} from '@/services';
import type { AttendanceRecord, AttendanceStatus } from '@/types';
import {
  buildDailySchedule,
  cn,
  extractScheduleFilterOptions,
  getTodayISODate,
  parseISODateLocal,
  shiftISODate,
  summarizeAttendanceRecords,
  type DailyClassItem,
} from '@/utils';

type AttendanceTab = 'checkin' | 'pending' | 'history';
type HistoryFilter = 'ALL' | 'PRESENT' | 'ABSENT' | 'CANCELLED';

const TAB_OPTIONS: readonly SegmentOption<AttendanceTab>[] = [
  { value: 'checkin', label: 'Daily Check-In' },
  { value: 'pending', label: 'Pending' },
  { value: 'history', label: 'History' },
];

interface PendingConfirmation {
  key: string;
  semesterId: string;
  subjectId: string;
  slotId: string;
  date: string;
  previousStatus: AttendanceStatus;
  nextStatus: AttendanceStatus;
  slotType?: 'lecture' | 'lab' | 'tutorial';
  startTime?: string;
  endTime?: string;
  subjectCode?: string;
  subjectName?: string;
}

function getStatusBadgeProps(status: AttendanceStatus): {
  label: string;
  variant: 'success' | 'danger' | 'neutral' | 'warning';
} {
  switch (status) {
    case 'PRESENT':
      return { label: 'Present', variant: 'success' };
    case 'ABSENT':
      return { label: 'Absent', variant: 'danger' };
    case 'CANCELLED':
      return { label: 'Cancelled', variant: 'neutral' };
    case 'NOT_MARKED':
      return { label: 'Not Marked', variant: 'warning' };
  }
}

export function AttendanceView() {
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

  const [activeTab, setActiveTab] = useState<AttendanceTab>('checkin');
  const [selectedDateISO, setSelectedDateISO] = useState<string>(() => getTodayISODate());
  const [divisionFilter, setDivisionFilter] = useState<string>('ALL');
  const [batchFilter, setBatchFilter] = useState<string>('ALL');
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('ALL');

  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmation | null>(null);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const filterOptions = useMemo(() => {
    const fromSlots = extractScheduleFilterOptions(slots);
    const divisions = new Set(fromSlots.divisions);
    const batches = new Set(fromSlots.batches);
    if (profile?.division) divisions.add(profile.division.toUpperCase());
    if (profile?.batch) batches.add(profile.batch.toUpperCase());
    return {
      divisions: Array.from(divisions).sort(),
      batches: Array.from(batches).sort(),
    };
  }, [profile, slots]);

  const dailySummary = useMemo(
    () =>
      buildDailySchedule({
        targetDate: parseISODateLocal(selectedDateISO),
        slots,
        subjects,
        holidays,
        exceptions,
        attendanceRecords,
        filters: {
          division: divisionFilter,
          batch: batchFilter,
        },
      }),
    [
      attendanceRecords,
      batchFilter,
      divisionFilter,
      exceptions,
      holidays,
      selectedDateISO,
      slots,
      subjects,
    ],
  );

  const recordsForSelectedDate = useMemo(
    () => attendanceRecords.filter((rec) => rec.date === selectedDateISO),
    [attendanceRecords, selectedDateISO],
  );

  const pendingSessions = useMemo(() => {
    if (!hasConfirmedTimetable) return [];
    return collectPendingAttendanceSessions({
      anchorDateISO: getTodayISODate(),
      lookbackDays: 7,
      semesterStartDate: semester?.startDate,
      slots,
      subjects,
      holidays,
      exceptions,
      attendanceRecords,
      filters: {
        division: divisionFilter,
        batch: batchFilter,
      },
    });
  }, [
    attendanceRecords,
    batchFilter,
    divisionFilter,
    exceptions,
    hasConfirmedTimetable,
    holidays,
    semester?.startDate,
    slots,
    subjects,
  ]);

  const historicalRecords = useMemo(() => {
    return [...attendanceRecords]
      .filter((rec) => rec.status !== 'NOT_MARKED')
      .filter((rec) => historyFilter === 'ALL' || rec.status === historyFilter)
      .sort((a, b) => {
        const d = b.date.localeCompare(a.date);
        if (d !== 0) return d;
        return (b.startTime ?? '').localeCompare(a.startTime ?? '');
      });
  }, [attendanceRecords, historyFilter]);

  const dayCounts = useMemo(() => {
    let present = 0;
    let absent = 0;
    let cancelled = 0;
    let notMarked = 0;

    for (const session of dailySummary.classes) {
      const effective = getEffectiveSessionStatus(session, recordsForSelectedDate);
      if (effective === 'PRESENT') present += 1;
      else if (effective === 'ABSENT') absent += 1;
      else if (effective === 'CANCELLED') cancelled += 1;
      else notMarked += 1;
    }

    return { present, absent, cancelled, notMarked };
  }, [dailySummary.classes, recordsForSelectedDate]);

  const handleRequestStatusChange = async (params: {
    key: string;
    date: string;
    session: DailyClassItem;
    currentStatus: AttendanceStatus;
    nextStatus: AttendanceStatus;
  }) => {
    if (!semester) return;
    if (params.currentStatus === params.nextStatus) return;

    const slotId = params.session.slotId ?? params.session.id;
    setActionError(null);

    const isAlreadyMarked =
      params.currentStatus === 'PRESENT' ||
      params.currentStatus === 'ABSENT' ||
      params.currentStatus === 'CANCELLED';

    if (isAlreadyMarked) {
      setPendingConfirm({
        key: params.key,
        semesterId: semester.id,
        subjectId: params.session.subjectId,
        slotId,
        date: params.date,
        previousStatus: params.currentStatus,
        nextStatus: params.nextStatus,
        slotType: params.session.slotType,
        startTime: params.session.startTime,
        endTime: params.session.endTime,
        subjectCode: params.session.subjectCode,
        subjectName: params.session.subjectName,
      });
      return;
    }

    setSavingKey(params.key);
    try {
      await markAttendance({
        semesterId: semester.id,
        subjectId: params.session.subjectId,
        slotId,
        date: params.date,
        status: params.nextStatus,
        slotType: params.session.slotType,
        startTime: params.session.startTime,
        endTime: params.session.endTime,
        subjectCode: params.session.subjectCode,
        subjectName: params.session.subjectName,
      });
    } catch (err: unknown) {
      if (err instanceof AttendanceConfirmationRequiredError) {
        setPendingConfirm({
          key: params.key,
          semesterId: semester.id,
          subjectId: params.session.subjectId,
          slotId,
          date: params.date,
          previousStatus: err.previousStatus,
          nextStatus: err.nextStatus,
          slotType: params.session.slotType,
          startTime: params.session.startTime,
          endTime: params.session.endTime,
          subjectCode: params.session.subjectCode,
          subjectName: params.session.subjectName,
        });
      } else {
        setActionError(err instanceof Error ? err.message : 'Unable to save attendance.');
      }
    } finally {
      setSavingKey(null);
    }
  };

  const handleRequestHistoryEdit = (record: AttendanceRecord, nextStatus: AttendanceStatus) => {
    if (record.status === nextStatus) return;
    setActionError(null);
    setPendingConfirm({
      key: record.id,
      semesterId: record.semesterId,
      subjectId: record.subjectId,
      slotId: record.slotId,
      date: record.date,
      previousStatus: record.status,
      nextStatus,
      slotType: record.slotType,
      startTime: record.startTime,
      endTime: record.endTime,
      subjectCode: record.subjectCode,
      subjectName: record.subjectName,
    });
  };

  const handleConfirmChange = async () => {
    if (!pendingConfirm) return;
    setSavingKey(pendingConfirm.key);
    setActionError(null);
    try {
      await editAttendance({
        semesterId: pendingConfirm.semesterId,
        subjectId: pendingConfirm.subjectId,
        slotId: pendingConfirm.slotId,
        date: pendingConfirm.date,
        status: pendingConfirm.nextStatus,
        slotType: pendingConfirm.slotType,
        startTime: pendingConfirm.startTime,
        endTime: pendingConfirm.endTime,
        subjectCode: pendingConfirm.subjectCode,
        subjectName: pendingConfirm.subjectName,
      });
      setPendingConfirm(null);
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Failed to update attendance.');
    } finally {
      setSavingKey(null);
    }
  };

  const renderConfirmationBanner = (targetKey: string) => {
    if (!pendingConfirm || pendingConfirm.key !== targetKey) {
      return null;
    }
    const prevBadge = getStatusBadgeProps(pendingConfirm.previousStatus);
    const nextBadge = getStatusBadgeProps(pendingConfirm.nextStatus);
    const isBusy = savingKey === targetKey;

    return (
      <div
        role="alertdialog"
        aria-label="Confirm attendance change"
        className="mt-3 rounded-2xl border border-amber-300/80 bg-amber-50/90 p-3 text-xs dark:border-amber-500/40 dark:bg-amber-950/50"
      >
        <p className="font-semibold text-amber-950 dark:text-amber-100">
          Confirm change: {prevBadge.label} → {nextBadge.label}?
        </p>
        <p className="mt-0.5 text-[11px] text-amber-800 dark:text-amber-200">
          This updates the existing record in IndexedDB without creating duplicates.
        </p>
        <div className="mt-2.5 flex gap-2">
          <Button
            size="sm"
            variant="outline"
            className="flex-1"
            disabled={isBusy}
            onClick={() => setPendingConfirm(null)}
          >
            Cancel
          </Button>
          <Button size="sm" className="flex-1" disabled={isBusy} onClick={handleConfirmChange}>
            {isBusy ? 'Updating...' : 'Confirm Change'}
          </Button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Attendance"
        subtitle="Offline check-in • Cancelled classes never affect %"
        action={
          pendingSessions.length > 0 ? (
            <Badge variant="warning">{pendingSessions.length} Pending</Badge>
          ) : (
            <Badge variant="success">All Caught Up</Badge>
          )
        }
      />

      {isLoading ? <LoadingState message="Loading attendance records..." /> : null}

      {!isLoading && error ? (
        <ErrorState
          title="Unable to load attendance"
          description={error}
          onRetry={() => window.location.reload()}
        />
      ) : null}

      {!isLoading && !error && !hasConfirmedTimetable ? (
        <EmptyState
          icon="check-circle"
          title="Verify your timetable first"
          description="Manual attendance marks classes from your verified timetable. Upload and confirm your timetable to start marking."
          actionLabel="Upload & Verify Timetable"
          onAction={() => navigate(ROUTES.TIMETABLE_UPLOAD)}
        />
      ) : null}

      {!isLoading && !error && hasConfirmedTimetable ? (
        <>
          <SegmentedControl
            options={TAB_OPTIONS}
            value={activeTab}
            onChange={setActiveTab}
            ariaLabel="Attendance views"
          />

          {actionError ? (
            <Card
              role="alert"
              className="border-red-200 bg-red-50/80 py-2.5 text-xs font-medium text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
            >
              {actionError}
            </Card>
          ) : null}

          {activeTab === 'checkin' ? (
            <>
              {/* Date Stepper */}
              <Card className="flex items-center justify-between gap-2 py-2.5">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setPendingConfirm(null);
                    setSelectedDateISO((prev) => shiftISODate(prev, -1));
                  }}
                >
                  <Icon name="chevron-left" className="h-4 w-4" />
                  Prev
                </Button>
                <div className="text-center">
                  <p className="text-xs font-extrabold text-aos-navy">
                    {dailySummary.displayDate} • {dailySummary.dayLabel}
                  </p>
                  <p className="text-[11px] font-medium text-aos-muted">
                    {dailySummary.dateISO}
                    {dailySummary.isToday ? ' (Today)' : ''}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setPendingConfirm(null);
                    setSelectedDateISO((prev) => shiftISODate(prev, 1));
                  }}
                >
                  Next
                  <Icon name="chevron-right" className="h-4 w-4" />
                </Button>
              </Card>

              {/* Cohort Filters */}
              <div className="grid grid-cols-2 gap-3 text-xs">
                <select
                  aria-label="Attendance division filter"
                  value={divisionFilter}
                  onChange={(e) => setDivisionFilter(e.target.value)}
                  className="aos-select py-2 text-xs"
                >
                  <option value="ALL">All Divisions</option>
                  {filterOptions.divisions.map((div) => (
                    <option key={div} value={div}>
                      Div {div}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Attendance batch filter"
                  value={batchFilter}
                  onChange={(e) => setBatchFilter(e.target.value)}
                  className="aos-select py-2 text-xs"
                >
                  <option value="ALL">All Batches</option>
                  {filterOptions.batches.map((b) => (
                    <option key={b} value={b}>
                      Batch {b}
                    </option>
                  ))}
                </select>
              </div>

              {/* 4-Status Summary Strip */}
              <div className="grid grid-cols-4 gap-2 text-center">
                <Card className="p-3">
                  <p className="text-[10px] font-bold text-aos-muted">Present</p>
                  <p className="mt-0.5 text-lg font-black text-emerald-700 dark:text-emerald-400">
                    {dayCounts.present}
                  </p>
                </Card>
                <Card className="p-3">
                  <p className="text-[10px] font-bold text-aos-muted">Absent</p>
                  <p className="mt-0.5 text-lg font-black text-red-700 dark:text-red-400">
                    {dayCounts.absent}
                  </p>
                </Card>
                <Card className="p-3">
                  <p className="text-[10px] font-bold text-aos-muted">Cancelled</p>
                  <p className="mt-0.5 text-lg font-black text-aos-navy">{dayCounts.cancelled}</p>
                </Card>
                <Card className="p-3">
                  <p className="text-[10px] font-bold text-aos-muted">Not Marked</p>
                  <p className="mt-0.5 text-lg font-black text-amber-700 dark:text-aos-yellow">
                    {dayCounts.notMarked}
                  </p>
                </Card>
              </div>

              {dailySummary.holiday ? (
                <EmptyState
                  icon="calendar"
                  title={`Holiday: ${dailySummary.holiday.title}`}
                  description="No classes scheduled on this holiday."
                />
              ) : dailySummary.classes.length === 0 ? (
                <EmptyState
                  icon="check-circle"
                  title={`No classes on ${dailySummary.dayLabel}`}
                  description="Use the date arrows above to check another day or view Pending sessions."
                  actionLabel="View Pending"
                  onAction={() => setActiveTab('pending')}
                />
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {dailySummary.classes.map((session) => {
                    const sessionKey = `${selectedDateISO}__${session.slotId ?? session.id}`;
                    const currentStatus = getEffectiveSessionStatus(
                      session,
                      recordsForSelectedDate,
                    );
                    const badgeProps = getStatusBadgeProps(currentStatus);
                    const isBusy = savingKey === sessionKey;

                    return (
                      <Card key={sessionKey}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] font-extrabold text-aos-navy">
                                {session.subjectCode}
                              </span>
                              <Badge variant={session.isPractical ? 'primary' : 'neutral'}>
                                {session.isPractical ? 'Practical' : 'Theory'}
                              </Badge>
                              {session.batch ? (
                                <Badge variant="secondary">{session.batch}</Badge>
                              ) : null}
                            </div>
                            <h2 className="mt-1 truncate text-sm font-extrabold text-aos-navy">
                              {session.subjectName}
                            </h2>
                            <p className="mt-0.5 text-xs text-aos-muted">
                              {session.startTime} – {session.endTime}
                              {session.room ? ` • ${session.room}` : ''}
                            </p>
                          </div>

                          <Badge variant={badgeProps.variant}>{badgeProps.label}</Badge>
                        </div>

                        <div className="mt-3 grid grid-cols-3 gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              handleRequestStatusChange({
                                key: sessionKey,
                                date: selectedDateISO,
                                session,
                                currentStatus,
                                nextStatus: 'PRESENT',
                              })
                            }
                            className={cn(
                              'flex min-h-10 items-center justify-center gap-1.5 rounded-full border text-xs font-bold transition-all active:scale-95',
                              currentStatus === 'PRESENT'
                                ? 'border-emerald-600 bg-emerald-600 text-white'
                                : 'border-aos-border bg-aos-bg text-aos-navy hover:border-emerald-500 hover:bg-emerald-500/10',
                            )}
                          >
                            <Icon name="check" className="h-3.5 w-3.5" />
                            Present
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              handleRequestStatusChange({
                                key: sessionKey,
                                date: selectedDateISO,
                                session,
                                currentStatus,
                                nextStatus: 'ABSENT',
                              })
                            }
                            className={cn(
                              'flex min-h-10 items-center justify-center gap-1.5 rounded-full border text-xs font-bold transition-all active:scale-95',
                              currentStatus === 'ABSENT'
                                ? 'border-red-600 bg-red-600 text-white'
                                : 'border-aos-border bg-aos-bg text-aos-navy hover:border-red-500 hover:bg-red-500/10',
                            )}
                          >
                            <Icon name="x" className="h-3.5 w-3.5" />
                            Absent
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              handleRequestStatusChange({
                                key: sessionKey,
                                date: selectedDateISO,
                                session,
                                currentStatus,
                                nextStatus: 'CANCELLED',
                              })
                            }
                            className={cn(
                              'flex min-h-10 items-center justify-center gap-1.5 rounded-full border text-xs font-bold transition-all active:scale-95',
                              currentStatus === 'CANCELLED'
                                ? 'border-[#102442] bg-[#102442] text-white'
                                : 'border-aos-border bg-aos-bg text-aos-muted hover:border-aos-navy hover:text-aos-navy',
                            )}
                          >
                            <Icon name="minus" className="h-3.5 w-3.5" />
                            Cancelled
                          </button>
                        </div>

                        {currentStatus !== 'NOT_MARKED' ? (
                          <div className="mt-2.5 flex justify-end">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                handleRequestStatusChange({
                                  key: sessionKey,
                                  date: selectedDateISO,
                                  session,
                                  currentStatus,
                                  nextStatus: 'NOT_MARKED',
                                })
                              }
                              className="text-xs font-bold text-aos-muted hover:text-aos-navy"
                            >
                              Reset to Not Marked
                            </button>
                          </div>
                        ) : null}

                        {renderConfirmationBanner(sessionKey)}
                      </Card>
                    );
                  })}
                </div>
              )}
            </>
          ) : null}

          {activeTab === 'pending' ? (
            pendingSessions.length === 0 ? (
              <EmptyState
                icon="check-circle"
                title="No pending attendance"
                description="All scheduled classes across the past 7 days have been marked."
              />
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {pendingSessions.map((item) => {
                  const pendingKey = `pending__${item.dateISO}__${item.session.slotId ?? item.session.id}`;
                  const isBusy = savingKey === pendingKey;

                  return (
                    <Card key={pendingKey}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge variant="warning">Pending</Badge>
                            <span className="text-xs font-semibold text-aos-muted">
                              {item.displayDate} ({item.dateISO})
                            </span>
                          </div>
                          <h3 className="mt-1 truncate text-sm font-extrabold text-aos-navy">
                            {item.session.subjectName}
                          </h3>
                          <p className="text-xs text-aos-muted">
                            {item.session.subjectCode} • {item.session.startTime} –{' '}
                            {item.session.endTime}
                          </p>
                        </div>
                      </div>

                      <div className="mt-3 grid grid-cols-3 gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() =>
                            handleRequestStatusChange({
                              key: pendingKey,
                              date: item.dateISO,
                              session: item.session,
                              currentStatus: 'NOT_MARKED',
                              nextStatus: 'PRESENT',
                            })
                          }
                        >
                          Present
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() =>
                            handleRequestStatusChange({
                              key: pendingKey,
                              date: item.dateISO,
                              session: item.session,
                              currentStatus: 'NOT_MARKED',
                              nextStatus: 'ABSENT',
                            })
                          }
                        >
                          Absent
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() =>
                            handleRequestStatusChange({
                              key: pendingKey,
                              date: item.dateISO,
                              session: item.session,
                              currentStatus: 'NOT_MARKED',
                              nextStatus: 'CANCELLED',
                            })
                          }
                        >
                          Cancelled
                        </Button>
                      </div>
                    </Card>
                  );
                })}
              </div>
            )
          ) : null}

          {activeTab === 'history' ? (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2">
                {(['ALL', 'PRESENT', 'ABSENT', 'CANCELLED'] as const).map((status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setHistoryFilter(status)}
                    className={cn(
                      'rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors',
                      historyFilter === status
                        ? 'bg-aos-yellow text-[#102442] dark:text-[#000000]'
                        : 'border border-aos-border bg-aos-surface text-aos-muted hover:text-aos-navy',
                    )}
                  >
                    {status === 'ALL'
                      ? 'All'
                      : status === 'PRESENT'
                        ? 'Present'
                        : status === 'ABSENT'
                          ? 'Absent'
                          : 'Cancelled'}
                  </button>
                ))}
              </div>

              {historicalRecords.length === 0 ? (
                <EmptyState
                  icon="clock"
                  title="No historical attendance yet"
                  description="Marked Present, Absent, and Cancelled sessions appear here chronologically."
                />
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {historicalRecords.map((rec) => {
                    const subject = subjects.find((s) => s.id === rec.subjectId);
                    const badge = getStatusBadgeProps(rec.status);

                    return (
                      <Card key={rec.id} className="p-4">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-bold text-aos-navy">{rec.date}</span>
                              {rec.startTime ? (
                                <span className="text-[11px] text-aos-muted">
                                  {rec.startTime}–{rec.endTime}
                                </span>
                              ) : null}
                              {rec.editCount && rec.editCount > 0 ? (
                                <Badge variant="neutral">Edited ×{rec.editCount}</Badge>
                              ) : null}
                            </div>
                            <p className="mt-1 truncate text-sm font-extrabold text-aos-navy">
                              {rec.subjectName ?? subject?.name ?? 'Class Session'}
                            </p>
                          </div>
                          <Badge variant={badge.variant}>{badge.label}</Badge>
                        </div>

                        <div className="mt-2.5 flex flex-wrap gap-2">
                          {(['PRESENT', 'ABSENT', 'CANCELLED', 'NOT_MARKED'] as const).map(
                            (target) =>
                              rec.status !== target ? (
                                <button
                                  key={target}
                                  type="button"
                                  onClick={() => handleRequestHistoryEdit(rec, target)}
                                  className="rounded-full border border-aos-border bg-aos-bg px-3 py-1 text-[11px] font-bold text-aos-navy hover:border-aos-yellow"
                                >
                                  Mark {getStatusBadgeProps(target).label}
                                </button>
                              ) : null,
                          )}
                        </div>

                        {renderConfirmationBanner(rec.id)}
                      </Card>
                    );
                  })}
                </div>
              )}
            </div>
          ) : null}

          {/* Subject-wise Live Attendance Summary */}
          <Card>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-extrabold text-aos-navy">Subject Attendance</h2>
              <span className="text-xs font-medium text-aos-muted">
                Excludes Cancelled &amp; Pending
              </span>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
              {subjects.map((subject) => {
                const subRecords = attendanceRecords.filter((r) => r.subjectId === subject.id);
                const stats = summarizeAttendanceRecords(
                  subRecords,
                  subject.targetPercentage ?? 75,
                );
                const tone =
                  stats.conducted === 0
                    ? 'neutral'
                    : stats.percentage >= stats.targetPercentage
                      ? 'success'
                      : stats.percentage >= stats.targetPercentage - 7
                        ? 'warning'
                        : 'danger';

                return (
                  <Link
                    key={subject.id}
                    to={getSubjectDetailRoute(subject.id)}
                    className="block rounded-2xl border border-aos-border bg-aos-bg/60 p-3.5 transition-colors hover:border-aos-yellow"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-extrabold text-aos-navy">
                          {subject.name}
                        </p>
                        <p className="text-xs text-aos-muted">
                          {stats.presentCount}/{stats.conducted} conducted
                          {stats.cancelledCount > 0 ? ` • ${stats.cancelledCount} cancelled` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Badge variant={tone}>
                          {stats.conducted === 0 ? 'No Marks' : `${stats.percentage.toFixed(0)}%`}
                        </Badge>
                        <Icon name="chevron-right" className="h-4 w-4 text-aos-muted" />
                      </div>
                    </div>
                    <ProgressBar
                      value={stats.conducted === 0 ? 0 : stats.percentage}
                      tone={tone === 'neutral' ? 'indigo' : tone}
                      height="sm"
                      className="mt-2.5"
                    />
                  </Link>
                );
              })}
            </div>
          </Card>
        </>
      ) : null}
    </div>
  );
}
