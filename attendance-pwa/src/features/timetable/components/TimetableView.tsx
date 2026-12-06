import { useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';

import { Badge, Button, Card, EmptyState, ErrorState, Icon, LoadingState } from '@/components';
import { ROUTES, WEEKDAY_LABELS } from '@/constants';
import { useActiveTimetable, useStudentProfile } from '@/hooks';
import { deleteVerifiedTimetableSlot, updateVerifiedTimetableSlot } from '@/services';
import type { DayOfWeek, TimetableSlot } from '@/types';
import {
  cn,
  extractScheduleFilterOptions,
  getCurrentDayOfWeek,
  slotMatchesCohortFilter,
} from '@/utils';

const DAY_PILLS: readonly { day: DayOfWeek; short: string; label: string }[] = [
  { day: 1, short: 'Mon', label: 'Monday' },
  { day: 2, short: 'Tue', label: 'Tuesday' },
  { day: 3, short: 'Wed', label: 'Wednesday' },
  { day: 4, short: 'Thu', label: 'Thursday' },
  { day: 5, short: 'Fri', label: 'Friday' },
  { day: 6, short: 'Sat', label: 'Saturday' },
  { day: 0, short: 'Sun', label: 'Sunday' },
] as const;

export function TimetableView() {
  const navigate = useNavigate();
  const location = useLocation();
  const locationState = location.state as { confirmedCount?: number } | null;

  const { profile } = useStudentProfile();
  const { semester, subjects, slots, isLoading, error, hasConfirmedTimetable } =
    useActiveTimetable();

  const todayWeekday = getCurrentDayOfWeek();
  const [selectedDay, setSelectedDay] = useState<DayOfWeek>(() => todayWeekday);
  const [divisionFilter, setDivisionFilter] = useState<string>('ALL');
  const [batchFilter, setBatchFilter] = useState<string>('ALL');

  const [editingSlotId, setEditingSlotId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    dayOfWeek: DayOfWeek;
    startTime: string;
    endTime: string;
    slotType: 'lecture' | 'lab' | 'tutorial';
    room: string;
    faculty: string;
    division: string;
    batch: string;
  } | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [isUpdatingSlot, setIsUpdatingSlot] = useState(false);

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

  const filteredSlots = useMemo(
    () =>
      slots.filter((slot) =>
        slotMatchesCohortFilter(slot, {
          division: divisionFilter,
          batch: batchFilter,
        }),
      ),
    [batchFilter, divisionFilter, slots],
  );

  const subjectById = new Map(subjects.map((sub) => [sub.id, sub]));
  const daySlots = filteredSlots.filter((slot) => slot.dayOfWeek === selectedDay);
  const activeDayMeta = DAY_PILLS.find((d) => d.day === selectedDay);

  const startEditingSlot = (slot: TimetableSlot) => {
    setEditError(null);
    setEditingSlotId(slot.id);
    setEditDraft({
      dayOfWeek: slot.dayOfWeek,
      startTime: slot.startTime,
      endTime: slot.endTime,
      slotType: slot.slotType ?? 'lecture',
      room: slot.room ?? '',
      faculty: slot.faculty ?? '',
      division: slot.division ?? '',
      batch: slot.batch ?? '',
    });
  };

  const handleSaveSlotUpdate = async (slotId: string) => {
    if (!editDraft) return;
    setEditError(null);
    setIsUpdatingSlot(true);
    try {
      await updateVerifiedTimetableSlot(slotId, {
        dayOfWeek: editDraft.dayOfWeek,
        startTime: editDraft.startTime,
        endTime: editDraft.endTime,
        slotType: editDraft.slotType,
        room: editDraft.room,
        faculty: editDraft.faculty,
        division: editDraft.division,
        batch: editDraft.batch,
      });
      setEditingSlotId(null);
      setEditDraft(null);
    } catch (err: unknown) {
      setEditError(err instanceof Error ? err.message : 'Unable to update timetable slot.');
    } finally {
      setIsUpdatingSlot(false);
    }
  };

  const handleDeleteSlot = async (slotId: string) => {
    await deleteVerifiedTimetableSlot(slotId);
    if (editingSlotId === slotId) {
      setEditingSlotId(null);
      setEditDraft(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-extrabold tracking-tight text-aos-navy sm:text-3xl">
              Weekly Timetable
            </h1>
            {hasConfirmedTimetable ? <Badge variant="success">Verified</Badge> : null}
          </div>
          <p className="mt-1 text-sm text-aos-muted">
            {semester
              ? `${semester.name} • ${filteredSlots.length} active slots`
              : `Today is ${WEEKDAY_LABELS[todayWeekday]}`}
          </p>
        </div>
        <Link to={ROUTES.SCHEDULE}>
          <Button variant="secondary" size="sm">
            <Icon name="clock" className="h-4 w-4" />
            Today
          </Button>
        </Link>
      </div>

      {locationState?.confirmedCount ? (
        <Card
          role="status"
          className="border-emerald-300 bg-emerald-50/80 py-3 text-xs font-bold text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-950/40 dark:text-emerald-200"
        >
          Timetable confirmed and activated ({locationState.confirmedCount} verified sessions saved
          in IndexedDB).
        </Card>
      ) : null}

      {/* AI Timetable Import Card */}
      <Card className="bg-[#102442] text-white dark:bg-[#121214]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-aos-yellow text-[#102442] shadow-xs dark:text-[#000000]">
              <Icon name="sparkles" className="h-5 w-5" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-extrabold text-white">Update / Import Timetable</h2>
                <Badge variant="primary">Offline</Badge>
              </div>
              <p className="mt-0.5 text-xs text-slate-300">
                Scan a new PDF or photo, or edit slots directly below.
              </p>
            </div>
          </div>
          <Link to={ROUTES.TIMETABLE_UPLOAD}>
            <Button size="sm" variant="primary">
              <Icon name="upload" className="h-4 w-4" />
              Upload
            </Button>
          </Link>
        </div>
      </Card>

      {/* Division & Batch Filters */}
      {hasConfirmedTimetable ? (
        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold tracking-widest text-aos-muted uppercase">
              Cohort Filter
            </span>
            {profile?.division || profile?.batch ? (
              <button
                type="button"
                onClick={() => {
                  setDivisionFilter(profile.division ? profile.division.toUpperCase() : 'ALL');
                  setBatchFilter(profile.batch ? profile.batch.toUpperCase() : 'ALL');
                }}
                className="text-xs font-extrabold text-aos-navy underline decoration-aos-yellow decoration-2 underline-offset-4"
              >
                My Cohort ({profile.division} / {profile.batch})
              </button>
            ) : null}
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <label className="block">
              <span className="text-xs font-bold text-aos-muted">Division</span>
              <select
                aria-label="Weekly division filter"
                value={divisionFilter}
                onChange={(e) => setDivisionFilter(e.target.value)}
                className="aos-select mt-1 py-2 text-xs"
              >
                <option value="ALL">All Divisions</option>
                {filterOptions.divisions.map((div) => (
                  <option key={div} value={div}>
                    Div {div}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="text-xs font-bold text-aos-muted">Batch</span>
              <select
                aria-label="Weekly batch filter"
                value={batchFilter}
                onChange={(e) => setBatchFilter(e.target.value)}
                className="aos-select mt-1 py-2 text-xs"
              >
                <option value="ALL">All Batches</option>
                {filterOptions.batches.map((b) => (
                  <option key={b} value={b}>
                    Batch {b}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </Card>
      ) : null}

      {/* Monday to Sunday Pills */}
      <div
        role="tablist"
        aria-label="Days of week"
        className="grid grid-cols-7 gap-1.5 rounded-[20px] border border-aos-border bg-aos-surface p-1.5 shadow-xs"
      >
        {DAY_PILLS.map((pill) => {
          const count = filteredSlots.filter((s) => s.dayOfWeek === pill.day).length;
          const isSelected = pill.day === selectedDay;
          const isTodayPill = pill.day === todayWeekday;

          return (
            <button
              key={pill.day}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setSelectedDay(pill.day)}
              className={cn(
                'relative flex flex-col items-center rounded-2xl py-2 text-xs font-bold transition-all duration-200 active:scale-95',
                isSelected
                  ? 'bg-aos-yellow text-[#102442] shadow-xs dark:text-[#000000]'
                  : 'text-aos-muted hover:bg-aos-bg hover:text-aos-navy',
              )}
            >
              <span>{pill.short}</span>
              <span
                className={cn(
                  'mt-0.5 text-[10px]',
                  isSelected ? 'text-[#102442]/80 dark:text-[#000000]/75' : 'text-aos-muted',
                )}
              >
                {count}
              </span>
              {isTodayPill ? (
                <span
                  aria-label="Today"
                  className={cn(
                    'mt-0.5 h-1.5 w-1.5 rounded-full',
                    isSelected ? 'bg-[#102442] dark:bg-[#000000]' : 'bg-aos-yellow',
                  )}
                />
              ) : null}
            </button>
          );
        })}
      </div>

      {isLoading ? <LoadingState message="Loading verified timetable..." /> : null}

      {!isLoading && error ? (
        <ErrorState
          title="Unable to load timetable"
          description={error}
          onRetry={() => window.location.reload()}
        />
      ) : null}

      {!isLoading && !error && !hasConfirmedTimetable ? (
        <EmptyState
          icon="calendar"
          title="No verified timetable active yet"
          description="Only verified timetable records become active. Upload your schedule or create a manual draft to verify and confirm."
          actionLabel="Upload & Verify Timetable"
          onAction={() => navigate(ROUTES.TIMETABLE_UPLOAD)}
        />
      ) : null}

      {!isLoading && !error && hasConfirmedTimetable && daySlots.length === 0 ? (
        <EmptyState
          icon="calendar"
          title={`No classes on ${activeDayMeta?.label ?? 'this day'}`}
          description="No verified lectures or practical sessions match the selected day and cohort filter."
          actionLabel="Open Daily Schedule"
          onAction={() => navigate(ROUTES.SCHEDULE)}
        />
      ) : null}

      {!isLoading && !error && daySlots.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {daySlots.map((slot) => {
            const subject = subjectById.get(slot.subjectId);
            const isLab = slot.slotType === 'lab';
            const isTutorial = slot.slotType === 'tutorial';
            const isEditingThis = editingSlotId === slot.id && editDraft !== null;

            return (
              <Card key={slot.id}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 gap-3">
                    <div className="flex flex-col items-center rounded-2xl border border-aos-border bg-aos-bg px-3 py-2 text-center">
                      <span className="text-xs font-extrabold text-aos-navy">{slot.startTime}</span>
                      <span className="text-[10px] text-aos-muted">to</span>
                      <span className="text-[11px] font-semibold text-aos-text">
                        {slot.endTime}
                      </span>
                    </div>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {subject ? (
                          <span className="text-[11px] font-extrabold text-aos-navy">
                            {subject.code}
                          </span>
                        ) : null}
                        <Badge variant={isLab ? 'primary' : 'neutral'}>
                          {isLab ? 'Practical' : isTutorial ? 'Tutorial' : 'Theory'}
                        </Badge>
                        {slot.division ? (
                          <Badge variant="neutral">Div {slot.division}</Badge>
                        ) : null}
                        {slot.batch ? <Badge variant="secondary">{slot.batch}</Badge> : null}
                      </div>
                      <h3 className="mt-1 truncate text-sm font-extrabold text-aos-navy">
                        {subject?.name ?? 'Verified Session'}
                      </h3>
                      <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-aos-muted">
                        {slot.room ? (
                          <span className="inline-flex items-center gap-1">
                            <Icon name="map-pin" className="h-3.5 w-3.5" />
                            {slot.room}
                          </span>
                        ) : null}
                        {slot.faculty || subject?.instructor ? (
                          <span>• {slot.faculty ?? subject?.instructor}</span>
                        ) : null}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      isEditingThis ? setEditingSlotId(null) : startEditingSlot(slot)
                    }
                    className="shrink-0 rounded-full px-3 py-1 text-xs font-extrabold text-aos-navy underline decoration-aos-yellow decoration-2 underline-offset-4 hover:bg-aos-bg"
                  >
                    {isEditingThis ? 'Close' : 'Edit'}
                  </button>
                </div>

                {isEditingThis && editDraft ? (
                  <div className="mt-3 space-y-2.5 border-t border-aos-border pt-3 text-xs">
                    {editError ? (
                      <p role="alert" className="font-medium text-red-600 dark:text-red-400">
                        {editError}
                      </p>
                    ) : null}

                    <div className="grid grid-cols-2 gap-2">
                      <label className="block">
                        <span className="text-[11px] font-bold text-aos-muted">Day</span>
                        <select
                          value={String(editDraft.dayOfWeek)}
                          onChange={(e) =>
                            setEditDraft({
                              ...editDraft,
                              dayOfWeek: Number(e.target.value) as DayOfWeek,
                            })
                          }
                          className="aos-select mt-1 py-1.5 text-xs"
                        >
                          {DAY_PILLS.map((d) => (
                            <option key={d.day} value={String(d.day)}>
                              {d.label}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="block">
                        <span className="text-[11px] font-bold text-aos-muted">Type</span>
                        <select
                          value={editDraft.slotType}
                          onChange={(e) =>
                            setEditDraft({
                              ...editDraft,
                              slotType: e.target.value as 'lecture' | 'lab' | 'tutorial',
                            })
                          }
                          className="aos-select mt-1 py-1.5 text-xs"
                        >
                          <option value="lecture">Theory</option>
                          <option value="lab">Practical</option>
                          <option value="tutorial">Tutorial</option>
                        </select>
                      </label>

                      <label className="block">
                        <span className="text-[11px] font-bold text-aos-muted">Start</span>
                        <input
                          type="time"
                          value={editDraft.startTime}
                          onChange={(e) =>
                            setEditDraft({ ...editDraft, startTime: e.target.value })
                          }
                          className="aos-input mt-1 py-1.5 text-xs"
                        />
                      </label>

                      <label className="block">
                        <span className="text-[11px] font-bold text-aos-muted">End</span>
                        <input
                          type="time"
                          value={editDraft.endTime}
                          onChange={(e) => setEditDraft({ ...editDraft, endTime: e.target.value })}
                          className="aos-input mt-1 py-1.5 text-xs"
                        />
                      </label>

                      <label className="block">
                        <span className="text-[11px] font-bold text-aos-muted">Room</span>
                        <input
                          type="text"
                          value={editDraft.room}
                          onChange={(e) => setEditDraft({ ...editDraft, room: e.target.value })}
                          className="aos-input mt-1 py-1.5 text-xs"
                        />
                      </label>

                      <label className="block">
                        <span className="text-[11px] font-bold text-aos-muted">Faculty</span>
                        <input
                          type="text"
                          value={editDraft.faculty}
                          onChange={(e) => setEditDraft({ ...editDraft, faculty: e.target.value })}
                          className="aos-input mt-1 py-1.5 text-xs"
                        />
                      </label>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-red-600 dark:text-red-400"
                        onClick={() => handleDeleteSlot(slot.id)}
                      >
                        Delete Slot
                      </Button>
                      <Button
                        size="sm"
                        disabled={isUpdatingSlot}
                        onClick={() => handleSaveSlotUpdate(slot.id)}
                      >
                        {isUpdatingSlot ? 'Saving...' : 'Save Update'}
                      </Button>
                    </div>
                  </div>
                ) : null}
              </Card>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
