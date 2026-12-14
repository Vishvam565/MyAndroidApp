import { WEEKDAY_LABELS } from "../constants/app";
import type {
  AcademicHoliday,
  AttendanceRecord,
  DayOfWeek,
  ISODateString,
  SlotType,
  Semester,
  Subject,
  TimetableException,
  TimetableSlot,
} from "../types/domain";
import {
  formatDisplayDate,
  getCurrentDayOfWeek,
  getTodayISODate,
} from "./date";
import { parseTimeToMinutes } from "./timetableValidation";
import { getApplicableHolidayForDate } from "./holidayEngine";

export type DailyClassStatus =
  "current" | "upcoming" | "completed" | "cancelled";

export interface DailyClassItem {
  kind: "class";
  id: string;
  slotId?: string;
  subjectId: string;
  subjectName: string;
  subjectCode: string;
  accentColor: string;
  startTime: string;
  endTime: string;
  room?: string;
  faculty?: string;
  division?: string;
  batch?: string;
  slotType: SlotType;
  isPractical: boolean;
  status: DailyClassStatus;
  minutesRemaining?: number;
  minutesUntilStart?: number;
  exceptionType?: "cancelled" | "rescheduled" | "extra";
  exceptionId?: string;
  exceptionReason?: string;
}

export interface DailyFreePeriodItem {
  kind: "free";
  id: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  status: "current" | "upcoming" | "completed";
}

export type DailyTimelineItem = DailyClassItem | DailyFreePeriodItem;

export interface DailyScheduleSummary {
  dateISO: ISODateString;
  dayOfWeek: DayOfWeek;
  dayLabel: string;
  displayDate: string;
  isToday: boolean;
  holiday: AcademicHoliday | null;
  items: DailyTimelineItem[];
  classes: DailyClassItem[];
  currentClass: DailyClassItem | null;
  upcomingClasses: DailyClassItem[];
  completedClasses: DailyClassItem[];
  practicalSessions: DailyClassItem[];
  cancelledClasses: DailyClassItem[];
  freePeriods: DailyFreePeriodItem[];
  noClassReason: "holiday" | "no-slots" | "all-cancelled" | null;
}

export interface ScheduleFilterOptions {
  division?: string;
  batch?: string;
}

export function normalizeSlotType(value: string | null | undefined): SlotType {
  const normalized = (value ?? "").trim().toLowerCase();
  if (
    normalized === "lab" ||
    normalized === "practical" ||
    normalized === "pr" ||
    normalized === "workshop"
  ) {
    return "lab";
  }
  if (normalized === "tutorial" || normalized === "tut") {
    return "tutorial";
  }
  return "lecture";
}

function cleanCohortToken(raw: string, kind: "division" | "batch"): string {
  const trimmed = raw.trim().toUpperCase();
  const strippedPrefix =
    kind === "division"
      ? trimmed.replace(/^(?:DIVISION|DIV)\s*[-:.]?\s*/i, "")
      : trimmed.replace(/^(?:BATCH|GROUP|GRP)\s*[-:.]?\s*/i, "");
  return strippedPrefix.replace(/[\s_-]+/g, "");
}

function splitCohortTokens(
  value: string | undefined,
  kind: "division" | "batch",
): string[] {
  if (!value) return [];
  return value
    .split(/[/,&+|]+/)
    .map((part) => cleanCohortToken(part, kind))
    .filter(Boolean);
}

function splitBatchPrefixDigits(
  token: string,
): { digits: string; core: string } | null {
  const withPrefix = /^(\d{1,2})([A-Z]+\d+[A-Z]?)$/.exec(token);
  if (withPrefix) {
    return { digits: withPrefix[1]!, core: withPrefix[2]! };
  }
  const coreOnly = /^([A-Z]+\d+[A-Z]?)$/.exec(token);
  if (coreOnly) {
    return { digits: "", core: coreOnly[1]! };
  }
  return null;
}

function batchTokenMatches(
  slotToken: string,
  filterToken: string,
  divisionContext: string,
): boolean {
  if (slotToken === "ALL" || filterToken === "ALL") return true;
  if (slotToken === filterToken) return true;

  const slotParts = splitBatchPrefixDigits(slotToken);
  const filterParts = splitBatchPrefixDigits(filterToken);

  if (slotParts && filterParts && slotParts.core === filterParts.core) {
    if (
      slotParts.digits === filterParts.digits ||
      slotParts.digits === "" ||
      filterParts.digits === ""
    ) {
      return true;
    }
  }

  if (divisionContext) {
    if (
      /^\d{1,2}$/.test(filterToken) &&
      (slotToken === `${divisionContext}${filterToken}` ||
        slotParts?.core === `${divisionContext}${filterToken}`)
    ) {
      return true;
    }
    if (
      /^\d{1,2}$/.test(slotToken) &&
      (filterToken === `${divisionContext}${slotToken}` ||
        filterParts?.core === `${divisionContext}${slotToken}`)
    ) {
      return true;
    }
  }

  return false;
}

export function slotMatchesCohortFilter(
  slot: Pick<TimetableSlot, "division" | "batch">,
  filters: ScheduleFilterOptions,
): boolean {
  const filterDivTokens = splitCohortTokens(filters.division, "division").filter(
    (token) => token !== "ALL",
  );
  const filterBatchTokens = splitCohortTokens(filters.batch, "batch").filter(
    (token) => token !== "ALL",
  );

  if (filterDivTokens.length > 0) {
    const slotDivTokens = splitCohortTokens(slot.division, "division");
    if (
      slotDivTokens.length > 0 &&
      !slotDivTokens.includes("ALL") &&
      !slotDivTokens.some((slotToken) => filterDivTokens.includes(slotToken))
    ) {
      return false;
    }
  }

  if (filterBatchTokens.length > 0) {
    const slotBatchTokens = splitCohortTokens(slot.batch, "batch");
    const divisionContext = filterDivTokens[0] ?? "";
    if (
      slotBatchTokens.length > 0 &&
      !slotBatchTokens.some((slotToken) =>
        filterBatchTokens.some((filterToken) =>
          batchTokenMatches(slotToken, filterToken, divisionContext),
        ),
      )
    ) {
      return false;
    }
  }

  return true;
}

export function extractScheduleFilterOptions(slots: readonly TimetableSlot[]): {
  divisions: string[];
  batches: string[];
} {
  const divisions = new Set<string>();
  const batches = new Set<string>();

  for (const slot of slots) {
    for (const divToken of splitCohortTokens(slot.division, "division")) {
      if (divToken !== "ALL") divisions.add(divToken);
    }
    for (const batchToken of splitCohortTokens(slot.batch, "batch")) {
      if (batchToken !== "ALL") batches.add(batchToken);
    }
  }

  return {
    divisions: Array.from(divisions).sort(),
    batches: Array.from(batches).sort(),
  };
}

function isSlotInSemester(
  slot: TimetableSlot,
  dateISO: ISODateString,
  semesterById: ReadonlyMap<string, Semester>,
): boolean {
  const semester = semesterById.get(slot.semesterId);
  // Keep legacy slots visible when their semester record is unavailable.
  return (
    !semester || (dateISO >= semester.startDate && dateISO <= semester.endDate)
  );
}

function classifyPeriodStatus(
  startMin: number,
  endMin: number,
  dateComparison: -1 | 0 | 1,
  nowMinutes: number,
): "current" | "upcoming" | "completed" {
  if (dateComparison < 0) return "completed";
  if (dateComparison > 0) return "upcoming";
  if (nowMinutes >= startMin && nowMinutes < endMin) return "current";
  if (nowMinutes < startMin) return "upcoming";
  return "completed";
}

export function buildDailySchedule(params: {
  targetDate?: Date;
  todayDate?: Date;
  nowMinutes?: number;
  slots: readonly TimetableSlot[];
  semesters?: readonly Semester[];
  subjects: readonly Subject[];
  holidays?: readonly AcademicHoliday[];
  exceptions?: readonly TimetableException[];
  attendanceRecords?: readonly AttendanceRecord[];
  filters?: ScheduleFilterOptions;
}): DailyScheduleSummary {
  const targetDate = params.targetDate ?? new Date();
  const todayDate = params.todayDate ?? new Date();
  const dateISO = getTodayISODate(targetDate);
  const todayISO = getTodayISODate(todayDate);
  const dayOfWeek = getCurrentDayOfWeek(targetDate);
  const dayLabel = WEEKDAY_LABELS[dayOfWeek];
  const displayDate = formatDisplayDate(targetDate);
  const isToday = dateISO === todayISO;
  const dateComparison: -1 | 0 | 1 =
    dateISO < todayISO ? -1 : dateISO > todayISO ? 1 : 0;
  const nowMinutes =
    params.nowMinutes ?? todayDate.getHours() * 60 + todayDate.getMinutes();

  const subjectMap = new Map(params.subjects.map((sub) => [sub.id, sub]));
  const filters = params.filters ?? {};
  const semesterById = new Map(
    (params.semesters ?? []).filter((s) => !s.deletedAt).map((semester) => [semester.id, semester]),
  );
  const matchingSemester =
    (params.semesters ?? []).find(
      (s) => !s.deletedAt && s.isActive && dateISO >= s.startDate && dateISO <= s.endDate,
    ) ??
    (params.semesters ?? []).find(
      (s) => !s.deletedAt && dateISO >= s.startDate && dateISO <= s.endDate,
    ) ??
    (params.semesters ?? []).find((s) => !s.deletedAt && s.isActive);

  const holiday = getApplicableHolidayForDate(
    params.holidays,
    dateISO,
    matchingSemester?.id,
  );

  const dayExceptions = (params.exceptions ?? []).filter(
    (ex) => !ex.deletedAt && ex.date === dateISO,
  );
  const exceptionBySlotId = new Map<string, TimetableException>();
  const extraExceptions: TimetableException[] = [];

  for (const ex of dayExceptions) {
    if (ex.type === "extra") {
      extraExceptions.push(ex);
    } else if (ex.slotId) {
      exceptionBySlotId.set(ex.slotId, ex);
    }
  }

  const cancelledAttendanceBySlotId = new Set(
    (params.attendanceRecords ?? [])
      .filter(
        (rec) =>
          !rec.deletedAt &&
          rec.date === dateISO &&
          rec.status === "CANCELLED" &&
          rec.slotId,
      )
      .map((rec) => rec.slotId),
  );

  const verifiedTodaySlots = params.slots.filter(
    (slot) =>
      !slot.deletedAt &&
      slot.isVerified !== false &&
      slot.dayOfWeek === dayOfWeek &&
      isSlotInSemester(slot, dateISO, semesterById) &&
      slotMatchesCohortFilter(slot, filters),
  );

  const rawClasses: DailyClassItem[] = [];

  for (const slot of verifiedTodaySlots) {
    const exception = exceptionBySlotId.get(slot.id);
    const subject = subjectMap.get(exception?.subjectId ?? slot.subjectId);

    const startTime =
      exception?.type === "rescheduled" && exception.newStartTime
        ? exception.newStartTime
        : slot.startTime;
    const endTime =
      exception?.type === "rescheduled" && exception.newEndTime
        ? exception.newEndTime
        : slot.endTime;

    const startMin = parseTimeToMinutes(startTime) ?? 0;
    const endMin = parseTimeToMinutes(endTime) ?? startMin + 60;

    const isCancelled =
      Boolean(holiday) ||
      exception?.type === "cancelled" ||
      cancelledAttendanceBySlotId.has(slot.id);
    const baseStatus = classifyPeriodStatus(
      startMin,
      endMin,
      dateComparison,
      nowMinutes,
    );
    const status: DailyClassStatus = isCancelled ? "cancelled" : baseStatus;
    const slotType = normalizeSlotType(exception?.slotType ?? slot.slotType);

    rawClasses.push({
      kind: "class",
      id: slot.id,
      slotId: slot.id,
      subjectId: subject?.id ?? slot.subjectId,
      subjectName: subject?.name ?? "Scheduled Session",
      subjectCode: subject?.code ?? "",
      accentColor: subject?.color ?? "#285900",
      startTime,
      endTime,
      room: exception?.newRoom ?? slot.room,
      faculty: exception?.newFaculty ?? slot.faculty ?? subject?.instructor,
      division: slot.division,
      batch: slot.batch,
      slotType,
      isPractical: slotType === "lab",
      status,
      minutesRemaining:
        status === "current" ? Math.max(0, endMin - nowMinutes) : undefined,
      minutesUntilStart:
        status === "upcoming" && isToday
          ? Math.max(0, startMin - nowMinutes)
          : undefined,
      exceptionType: isCancelled
        ? "cancelled"
        : exception?.type === "rescheduled"
          ? "rescheduled"
          : undefined,
      exceptionId: exception?.id ?? holiday?.id,
      exceptionReason: holiday ? holiday.title : exception?.reason,
    });
  }

  for (const extra of extraExceptions) {
    if (
      !slotMatchesCohortFilter(
        { division: extra.division, batch: extra.batch },
        filters,
      )
    ) {
      continue;
    }
    const subject = extra.subjectId
      ? subjectMap.get(extra.subjectId)
      : undefined;
    const startTime = extra.newStartTime ?? "09:00";
    const endTime = extra.newEndTime ?? "10:00";
    const startMin = parseTimeToMinutes(startTime) ?? 0;
    const endMin = parseTimeToMinutes(endTime) ?? startMin + 60;
    const baseStatus = classifyPeriodStatus(
      startMin,
      endMin,
      dateComparison,
      nowMinutes,
    );
    const status: DailyClassStatus = holiday ? "cancelled" : baseStatus;
    const slotType = normalizeSlotType(extra.slotType);

    rawClasses.push({
      kind: "class",
      id: extra.id,
      slotId: extra.id,
      subjectId: subject?.id ?? extra.subjectId ?? extra.id,
      subjectName: subject?.name ?? extra.reason ?? "Extra Class",
      subjectCode: subject?.code ?? "EXTRA",
      accentColor: subject?.color ?? "#4F8700",
      startTime,
      endTime,
      room: extra.newRoom,
      faculty: extra.newFaculty ?? subject?.instructor,
      division: extra.division,
      batch: extra.batch,
      slotType,
      isPractical: slotType === "lab",
      status,
      minutesRemaining:
        status === "current" ? Math.max(0, endMin - nowMinutes) : undefined,
      minutesUntilStart:
        status === "upcoming" && isToday
          ? Math.max(0, startMin - nowMinutes)
          : undefined,
      exceptionType: holiday ? "cancelled" : "extra",
      exceptionId: holiday ? holiday.id : extra.id,
      exceptionReason: holiday ? holiday.title : extra.reason,
    });
  }

  const classes = [...rawClasses].sort((a, b) => {
    const startDiff =
      (parseTimeToMinutes(a.startTime) ?? 0) -
      (parseTimeToMinutes(b.startTime) ?? 0);
    if (startDiff !== 0) return startDiff;
    const endDiff =
      (parseTimeToMinutes(a.endTime) ?? 0) -
      (parseTimeToMinutes(b.endTime) ?? 0);
    if (endDiff !== 0) return endDiff;
    return a.id.localeCompare(b.id);
  });
  const items: DailyTimelineItem[] = [];
  const freePeriods: DailyFreePeriodItem[] = [];

  let prevActiveEndMin: number | null = null;
  let prevActiveEndTime: string | null = null;

  for (const cls of classes) {
    const startMin = parseTimeToMinutes(cls.startTime) ?? 0;
    const endMin = parseTimeToMinutes(cls.endTime) ?? startMin;

    if (
      cls.status !== "cancelled" &&
      prevActiveEndMin !== null &&
      prevActiveEndTime !== null &&
      startMin - prevActiveEndMin >= 15
    ) {
      const freeStatus = classifyPeriodStatus(
        prevActiveEndMin,
        startMin,
        dateComparison,
        nowMinutes,
      );
      const freeItem: DailyFreePeriodItem = {
        kind: "free",
        id: `free-${prevActiveEndTime}-${cls.startTime}`,
        startTime: prevActiveEndTime,
        endTime: cls.startTime,
        durationMinutes: startMin - prevActiveEndMin,
        status: freeStatus,
      };
      freePeriods.push(freeItem);
      items.push(freeItem);
    }

    items.push(cls);

    if (
      cls.status !== "cancelled" &&
      (prevActiveEndMin === null || endMin > prevActiveEndMin)
    ) {
      prevActiveEndMin = endMin;
      prevActiveEndTime = cls.endTime;
    }
  }

  const currentClass = classes.find((c) => c.status === "current") ?? null;
  const upcomingClasses = classes.filter((c) => c.status === "upcoming");
  const completedClasses = classes.filter((c) => c.status === "completed");
  const practicalSessions = classes.filter(
    (c) => c.isPractical && c.status !== "cancelled",
  );
  const cancelledClasses = classes.filter((c) => c.status === "cancelled");

  let noClassReason: DailyScheduleSummary["noClassReason"] = null;
  if (holiday) {
    noClassReason = "holiday";
  } else if (classes.length === 0) {
    noClassReason = "no-slots";
  } else if (cancelledClasses.length === classes.length) {
    noClassReason = "all-cancelled";
  }

  return {
    dateISO,
    dayOfWeek,
    dayLabel,
    displayDate,
    isToday,
    holiday,
    items,
    classes,
    currentClass,
    upcomingClasses,
    completedClasses,
    practicalSessions,
    cancelledClasses,
    freePeriods,
    noClassReason,
  };
}
