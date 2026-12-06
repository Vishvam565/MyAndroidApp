import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Icon,
  LoadingState,
  PageHeader,
  SegmentedControl,
  type SegmentOption,
} from '@/components';
import { ROUTES } from '@/constants';
import { useActiveTimetable, useStudentProfile } from '@/hooks';
import {
  addExtraClassForDate,
  cancelSlotForDate,
  markDateAsHoliday,
  removeHoliday,
  removeTimetableException,
  rescheduleSlotForDate,
} from '@/services';
import {
  buildDailySchedule,
  cn,
  extractScheduleFilterOptions,
  formatDurationMinutes,
  getTodayISODate,
  parseISODateLocal,
  shiftISODate,
} from '@/utils';

type DailyFilter = 'all' | 'theory' | 'practical' | 'upcoming';

const FILTER_OPTIONS: readonly SegmentOption<DailyFilter>[] = [
  { value: 'all', label: 'All' },
  { value: 'theory', label: 'Theory' },
  { value: 'practical', label: 'Practical' },
  { value: 'upcoming', label: 'Upcoming' },
];

export function DailyScheduleView() {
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

  const [selectedDateISO, setSelectedDateISO] = useState<string>(() => getTodayISODate());
  const [filter, setFilter] = useState<DailyFilter>('all');
  const [divisionFilter, setDivisionFilter] = useState<string>('ALL');
  const [batchFilter, setBatchFilter] = useState<string>('ALL');

  const [showHolidayForm, setShowHolidayForm] = useState(false);
  const [holidayTitle, setHolidayTitle] = useState('');
  const [showExtraForm, setShowExtraForm] = useState(false);
  const [extraSubjectId, setExtraSubjectId] = useState('');
  const [extraStartTime, setExtraStartTime] = useState('16:00');
  const [extraEndTime, setExtraEndTime] = useState('17:00');
  const [extraSlotType, setExtraSlotType] = useState<'lecture' | 'lab' | 'tutorial'>('lecture');
  const [extraRoom, setExtraRoom] = useState('');
  const [extraReason, setExtraReason] = useState('');

  const [rescheduleTargetSlotId, setRescheduleTargetSlotId] = useState<string | null>(null);
  const [rescheduleStart, setRescheduleStart] = useState('');
  const [rescheduleEnd, setRescheduleEnd] = useState('');
  const [rescheduleRoom, setRescheduleRoom] = useState('');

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

  const summary = useMemo(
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

  const visibleItems = useMemo(() => {
    if (filter === 'all') {
      return summary.items;
    }
    return summary.items.filter((item) => {
      if (item.kind === 'free') return false;
      if (filter === 'practical') return item.isPractical;
      if (filter === 'theory') return !item.isPractical;
      return item.status === 'upcoming' || item.status === 'current';
    });
  }, [filter, summary.items]);

  const handleMarkHoliday = async () => {
    if (!semester) return;
    setActionError(null);
    try {
      await markDateAsHoliday({
        semesterId: semester.id,
        date: summary.dateISO,
        title: holidayTitle || 'Holiday',
      });
      setHolidayTitle('');
      setShowHolidayForm(false);
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Unable to save holiday.');
    }
  };

  const handleAddExtraClass = async () => {
    if (!semester) return;
    setActionError(null);
    try {
      await addExtraClassForDate({
        semesterId: semester.id,
        date: summary.dateISO,
        subjectId: extraSubjectId || subjects[0]?.id,
        startTime: extraStartTime,
        endTime: extraEndTime,
        slotType: extraSlotType,
        room: extraRoom,
        division: divisionFilter !== 'ALL' ? divisionFilter : undefined,
        batch: batchFilter !== 'ALL' ? batchFilter : undefined,
        reason: extraReason || 'Extra Class',
      });
      setExtraRoom('');
      setExtraReason('');
      setShowExtraForm(false);
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Unable to add extra class.');
    }
  };

  const handleRescheduleSave = async (slotId: string) => {
    if (!semester) return;
    setActionError(null);
    try {
      await rescheduleSlotForDate({
        semesterId: semester.id,
        date: summary.dateISO,
        slotId,
        newStartTime: rescheduleStart,
        newEndTime: rescheduleEnd,
        newRoom: rescheduleRoom,
      });
      setRescheduleTargetSlotId(null);
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Unable to reschedule class.');
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Daily Schedule"
        subtitle={`${summary.displayDate} • ${summary.dayLabel}${summary.isToday ? ' (Today)' : ''}`}
        backTo={ROUTES.TIMETABLE}
        backLabel="Weekly Timetable"
        action={
          <Button size="sm" variant="outline" onClick={() => setSelectedDateISO(getTodayISODate())}>
            Today
          </Button>
        }
      />

      {/* Date Stepper */}
      <Card className="flex items-center justify-between gap-2 py-2.5">
        <Button
          size="sm"
          variant="ghost"
          onClick={() => setSelectedDateISO((prev) => shiftISODate(prev, -1))}
          aria-label="Previous day"
        >
          <Icon name="chevron-left" className="h-4 w-4" />
          Prev
        </Button>
        <div className="text-center">
          <p className="text-xs font-extrabold text-aos-navy">{summary.dayLabel}</p>
          <p className="text-[11px] font-medium text-aos-muted">{summary.dateISO}</p>
        </div>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => setSelectedDateISO((prev) => shiftISODate(prev, 1))}
          aria-label="Next day"
        >
          Next
          <Icon name="chevron-right" className="h-4 w-4" />
        </Button>
      </Card>

      {isLoading ? <LoadingState message="Loading daily schedule..." /> : null}

      {!isLoading && error ? (
        <ErrorState
          title="Unable to load daily schedule"
          description={error}
          onRetry={() => window.location.reload()}
        />
      ) : null}

      {!isLoading && !error && !hasConfirmedTimetable ? (
        <EmptyState
          icon="clock"
          title="No verified timetable active yet"
          description="Verify and confirm your timetable first so your daily classes, timings, and free periods appear automatically."
          actionLabel="Upload & Verify Timetable"
          onAction={() => navigate(ROUTES.TIMETABLE_UPLOAD)}
        />
      ) : null}

      {!isLoading && !error && hasConfirmedTimetable ? (
        <>
          {/* Current Class Spotlight */}
          {summary.currentClass ? (
            <Card className="bg-[#102442] text-white dark:bg-[#121214]">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-aos-yellow px-3 py-0.5 text-[11px] font-extrabold text-[#102442] dark:text-[#000000]">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#102442] dark:bg-[#000000]" />
                    Current Class
                  </span>
                  <h2 className="mt-2.5 text-lg font-extrabold tracking-tight text-white">
                    {summary.currentClass.subjectName}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-300">
                    {summary.currentClass.startTime} – {summary.currentClass.endTime}
                    {summary.currentClass.room ? ` • ${summary.currentClass.room}` : ''}
                  </p>
                </div>
                {summary.currentClass.minutesRemaining !== undefined ? (
                  <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-bold text-aos-yellow">
                    {formatDurationMinutes(summary.currentClass.minutesRemaining)} left
                  </span>
                ) : null}
              </div>
            </Card>
          ) : null}

          {/* Quick Summary Strip */}
          <div className="grid grid-cols-4 gap-2 text-center">
            <Card className="p-3">
              <p className="text-[10px] font-bold text-aos-muted">Upcoming</p>
              <p className="mt-0.5 text-lg font-black text-aos-navy">
                {summary.upcomingClasses.length}
              </p>
            </Card>
            <Card className="p-3">
              <p className="text-[10px] font-bold text-aos-muted">Done</p>
              <p className="mt-0.5 text-lg font-black text-emerald-700 dark:text-emerald-400">
                {summary.completedClasses.length}
              </p>
            </Card>
            <Card className="p-3">
              <p className="text-[10px] font-bold text-aos-muted">Labs</p>
              <p className="mt-0.5 text-lg font-black text-amber-700 dark:text-aos-yellow">
                {summary.practicalSessions.length}
              </p>
            </Card>
            <Card className="p-3">
              <p className="text-[10px] font-bold text-aos-muted">Free</p>
              <p className="mt-0.5 text-lg font-black text-aos-navy">
                {summary.freePeriods.length}
              </p>
            </Card>
          </div>

          {/* Cohort Filters + Holiday / Exception Controls */}
          <Card className="space-y-3">
            <div className="grid grid-cols-2 gap-3 text-xs">
              <select
                aria-label="Daily division filter"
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
                aria-label="Daily batch filter"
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

            <div className="flex gap-2">
              {!summary.holiday ? (
                <Button
                  size="sm"
                  variant="outline"
                  className="flex-1"
                  onClick={() => {
                    setShowExtraForm(false);
                    setShowHolidayForm((prev) => !prev);
                  }}
                >
                  Mark Holiday
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="secondary"
                className="flex-1"
                disabled={Boolean(summary.holiday)}
                onClick={() => {
                  setShowHolidayForm(false);
                  setShowExtraForm((prev) => !prev);
                }}
              >
                <Icon name="plus" className="h-3.5 w-3.5" />
                Extra Class
              </Button>
            </div>

            {actionError ? (
              <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
                {actionError}
              </p>
            ) : null}

            {showHolidayForm ? (
              <div className="space-y-2 rounded-2xl border border-aos-border bg-aos-bg/70 p-3 text-xs">
                <label className="block">
                  <span className="text-[11px] font-bold text-aos-navy">
                    Holiday Reason / Title
                  </span>
                  <input
                    type="text"
                    value={holidayTitle}
                    onChange={(e) => setHolidayTitle(e.target.value)}
                    placeholder="e.g., Public Holiday or Study Break"
                    className="aos-input mt-1 py-2 text-xs"
                  />
                </label>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="flex-1"
                    onClick={() => setShowHolidayForm(false)}
                  >
                    Cancel
                  </Button>
                  <Button size="sm" className="flex-1" onClick={handleMarkHoliday}>
                    Save Holiday
                  </Button>
                </div>
              </div>
            ) : null}

            {showExtraForm ? (
              <div className="space-y-2.5 rounded-2xl border border-aos-border bg-aos-bg/70 p-3 text-xs">
                <p className="font-extrabold text-aos-navy">
                  Add Extra / Makeup Class for {summary.dateISO}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <label className="col-span-2 block">
                    <span className="text-[11px] font-bold text-aos-muted">Subject</span>
                    <select
                      value={extraSubjectId || subjects[0]?.id || ''}
                      onChange={(e) => setExtraSubjectId(e.target.value)}
                      className="aos-select mt-1 py-1.5 text-xs"
                    >
                      {subjects.map((sub) => (
                        <option key={sub.id} value={sub.id}>
                          {sub.code} — {sub.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block">
                    <span className="text-[11px] font-bold text-aos-muted">Start Time</span>
                    <input
                      type="time"
                      value={extraStartTime}
                      onChange={(e) => setExtraStartTime(e.target.value)}
                      className="aos-input mt-1 py-1.5 text-xs"
                    />
                  </label>

                  <label className="block">
                    <span className="text-[11px] font-bold text-aos-muted">End Time</span>
                    <input
                      type="time"
                      value={extraEndTime}
                      onChange={(e) => setExtraEndTime(e.target.value)}
                      className="aos-input mt-1 py-1.5 text-xs"
                    />
                  </label>

                  <label className="block">
                    <span className="text-[11px] font-bold text-aos-muted">Type</span>
                    <select
                      value={extraSlotType}
                      onChange={(e) =>
                        setExtraSlotType(e.target.value as 'lecture' | 'lab' | 'tutorial')
                      }
                      className="aos-select mt-1 py-1.5 text-xs"
                    >
                      <option value="lecture">Theory</option>
                      <option value="lab">Practical</option>
                      <option value="tutorial">Tutorial</option>
                    </select>
                  </label>

                  <label className="block">
                    <span className="text-[11px] font-bold text-aos-muted">Room</span>
                    <input
                      type="text"
                      value={extraRoom}
                      placeholder="e.g., LH-101"
                      onChange={(e) => setExtraRoom(e.target.value)}
                      className="aos-input mt-1 py-1.5 text-xs"
                    />
                  </label>
                </div>

                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="flex-1"
                    onClick={() => setShowExtraForm(false)}
                  >
                    Cancel
                  </Button>
                  <Button size="sm" className="flex-1" onClick={handleAddExtraClass}>
                    Add Session
                  </Button>
                </div>
              </div>
            ) : null}
          </Card>

          <SegmentedControl
            options={FILTER_OPTIONS}
            value={filter}
            onChange={setFilter}
            ariaLabel="Filter daily classes"
          />

          {/* Holiday or No-Class Messages */}
          {summary.holiday ? (
            <Card className="border-amber-300/80 bg-amber-50/75 text-center py-8 dark:border-amber-500/30 dark:bg-amber-950/30">
              <Badge variant="warning">Holiday</Badge>
              <h2 className="mt-3 text-lg font-bold text-slate-900 dark:text-slate-50">
                {summary.holiday.title}
              </h2>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                No classes scheduled on {summary.displayDate}. Enjoy your holiday!
              </p>
              <div className="mt-4">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => removeHoliday(summary.holiday!.id)}
                >
                  Remove Holiday
                </Button>
              </div>
            </Card>
          ) : summary.noClassReason === 'no-slots' ? (
            <EmptyState
              icon="calendar"
              title={`No classes on ${summary.dayLabel}`}
              description="You have no regular lectures or practical sessions scheduled on this day."
              actionLabel="Add Extra Class"
              onAction={() => setShowExtraForm(true)}
            />
          ) : visibleItems.length === 0 ? (
            <EmptyState
              icon="clock"
              title="No classes match this filter"
              description="Switch back to All to see your completed, cancelled, or free-period blocks."
              actionLabel="Show All"
              onAction={() => setFilter('all')}
            />
          ) : (
            <div className="relative space-y-3 pl-4 before:absolute before:top-4 before:bottom-4 before:left-1.5 before:w-0.5 before:bg-aos-border">
              {summary.noClassReason === 'all-cancelled' ? (
                <Card className="border-aos-yellow bg-aos-yellow/15 py-2.5 text-xs font-bold text-aos-navy">
                  All scheduled classes for {summary.dayLabel} are currently cancelled.
                </Card>
              ) : null}

              {visibleItems.map((item) => {
                if (item.kind === 'free') {
                  return (
                    <div key={item.id} className="relative">
                      <span
                        aria-hidden="true"
                        className="ring-aos-bg absolute top-4 -left-4 h-2.5 w-2.5 rounded-full bg-aos-border ring-4"
                      />
                      <Card className="border-dashed border-aos-border bg-aos-surface/60 py-2.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2 text-aos-muted">
                            <Icon name="clock" className="h-3.5 w-3.5 text-aos-muted" />
                            <span className="font-bold text-aos-navy">Free Period</span>
                            <span>
                              ({item.startTime} – {item.endTime})
                            </span>
                          </div>
                          <Badge variant="neutral">
                            {formatDurationMinutes(item.durationMinutes)}
                          </Badge>
                        </div>
                      </Card>
                    </div>
                  );
                }

                const isRescheduling = rescheduleTargetSlotId === item.slotId;

                return (
                  <div key={item.id} className="relative">
                    <span
                      aria-hidden="true"
                      className={cn(
                        'ring-aos-bg absolute top-5 -left-4 h-3 w-3 rounded-full ring-4',
                        item.status === 'current'
                          ? 'bg-aos-yellow'
                          : item.status === 'completed'
                            ? 'bg-emerald-600'
                            : item.status === 'cancelled'
                              ? 'bg-red-600'
                              : 'bg-[#102442]',
                      )}
                    />

                    <Card
                      className={cn(
                        item.status === 'current' && 'border-aos-yellow ring-1 ring-aos-yellow/40',
                        item.status === 'cancelled' && 'opacity-75',
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-extrabold text-aos-navy">
                              {item.startTime} – {item.endTime}
                            </span>
                            <Badge variant={item.isPractical ? 'primary' : 'neutral'}>
                              {item.isPractical
                                ? 'Practical'
                                : item.slotType === 'tutorial'
                                  ? 'Tutorial'
                                  : 'Theory'}
                            </Badge>
                            {item.batch ? <Badge variant="secondary">{item.batch}</Badge> : null}
                            {item.exceptionType === 'rescheduled' ? (
                              <Badge variant="warning">Rescheduled</Badge>
                            ) : null}
                            {item.exceptionType === 'extra' ? (
                              <Badge variant="primary">Extra</Badge>
                            ) : null}
                          </div>

                          <h3
                            className={cn(
                              'mt-1.5 truncate text-base font-extrabold text-aos-navy',
                              item.status === 'cancelled' && 'line-through',
                            )}
                          >
                            {item.subjectName}
                          </h3>

                          <p className="mt-0.5 text-xs text-aos-muted">
                            {item.subjectCode}
                            {item.room ? ` • ${item.room}` : ''}
                            {item.faculty ? ` • ${item.faculty}` : ''}
                          </p>
                        </div>

                        <Badge
                          variant={
                            item.status === 'current'
                              ? 'primary'
                              : item.status === 'completed'
                                ? 'success'
                                : item.status === 'cancelled'
                                  ? 'danger'
                                  : 'neutral'
                          }
                        >
                          {item.status === 'current'
                            ? 'Now'
                            : item.status === 'completed'
                              ? 'Completed'
                              : item.status === 'cancelled'
                                ? 'Cancelled'
                                : item.minutesUntilStart !== undefined
                                  ? `In ${formatDurationMinutes(item.minutesUntilStart)}`
                                  : 'Upcoming'}
                        </Badge>
                      </div>

                      {/* Exception / Cancellation Controls */}
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-aos-border pt-2.5 text-xs">
                        {item.exceptionId ? (
                          <button
                            type="button"
                            onClick={() => removeTimetableException(item.exceptionId!)}
                            className="font-bold text-aos-navy underline decoration-aos-yellow decoration-2 underline-offset-4"
                          >
                            {item.exceptionType === 'extra'
                              ? 'Remove Extra Class'
                              : 'Restore Original Class'}
                          </button>
                        ) : item.slotId && semester ? (
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() =>
                                cancelSlotForDate({
                                  semesterId: semester.id,
                                  date: summary.dateISO,
                                  slotId: item.slotId!,
                                })
                              }
                              className="font-bold text-red-600 hover:text-red-700 dark:text-red-400"
                            >
                              Cancel Today
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRescheduleTargetSlotId(isRescheduling ? null : item.slotId!);
                                setRescheduleStart(item.startTime);
                                setRescheduleEnd(item.endTime);
                                setRescheduleRoom(item.room ?? '');
                              }}
                              className="font-bold text-aos-muted hover:text-aos-navy"
                            >
                              {isRescheduling ? 'Close' : 'Reschedule'}
                            </button>
                          </div>
                        ) : (
                          <span />
                        )}

                        <button
                          type="button"
                          onClick={() => navigate(ROUTES.ATTENDANCE)}
                          className="font-extrabold text-aos-navy underline decoration-aos-yellow decoration-2 underline-offset-4"
                        >
                          Mark Attendance →
                        </button>
                      </div>

                      {isRescheduling && item.slotId ? (
                        <div className="mt-2.5 grid grid-cols-2 gap-2 rounded-2xl border border-aos-border bg-aos-bg/70 p-3 text-xs">
                          <label className="block">
                            <span className="text-[10px] font-bold text-aos-muted">New Start</span>
                            <input
                              type="time"
                              value={rescheduleStart}
                              onChange={(e) => setRescheduleStart(e.target.value)}
                              className="aos-input mt-0.5 py-1.5 text-xs"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[10px] font-bold text-aos-muted">New End</span>
                            <input
                              type="time"
                              value={rescheduleEnd}
                              onChange={(e) => setRescheduleEnd(e.target.value)}
                              className="aos-input mt-0.5 py-1.5 text-xs"
                            />
                          </label>
                          <label className="col-span-2 block">
                            <span className="text-[10px] font-bold text-aos-muted">Room</span>
                            <input
                              type="text"
                              value={rescheduleRoom}
                              onChange={(e) => setRescheduleRoom(e.target.value)}
                              className="aos-input mt-0.5 py-1.5 text-xs"
                            />
                          </label>
                          <div className="col-span-2 flex justify-end gap-2">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setRescheduleTargetSlotId(null)}
                            >
                              Cancel
                            </Button>
                            <Button size="sm" onClick={() => handleRescheduleSave(item.slotId!)}>
                              Apply
                            </Button>
                          </div>
                        </div>
                      ) : null}
                    </Card>
                  </div>
                );
              })}
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
