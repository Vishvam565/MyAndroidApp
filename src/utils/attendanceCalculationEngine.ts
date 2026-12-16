import { DEFAULT_ATTENDANCE_TARGET } from "@/constants/app";
import type {
  AcademicHoliday,
  AttendanceRecord,
  AttendanceStatus,
  ISODateString,
  Semester,
  SlotType,
  Subject,
  TimetableException,
  TimetableSlot,
} from "@/types/domain";
import { parseISODateLocal, shiftISODate, getCurrentDayOfWeek } from "@/utils/date";
import { getApplicableHolidayForDate } from "@/utils/holidayEngine";
import {
  isSlotEffectiveOnDate,
  normalizeSlotType,
  slotMatchesCohortFilter,
  type ScheduleFilterOptions,
} from "@/utils/cohortFilters";

export type SessionCategoryFilter = "ALL" | "THEORY" | "PRACTICAL";

export interface AttendanceEngineSession {
  id?: string;
  slotId?: string;
  subjectId: string;
  subjectCode?: string;
  subjectName?: string;
  date: ISODateString;
  startTime?: string;
  endTime?: string;
  room?: string;
  batch?: string;
  status: AttendanceStatus;
  slotType?: SlotType;
  targetPercentage?: number;
}

export interface AttendanceCalculationFilter {
  startDate?: ISODateString;
  endDate?: ISODateString;
  category?: SessionCategoryFilter;
  subjectId?: string;
}

export interface AttendanceMetrics {
  percentage: number;
  hasEligibleSessions: boolean;
  presentCount: number;
  absentCount: number;
  cancelledCount: number;
  pendingCount: number;
  totalEligibleSessions: number;
  targetPercentage: number;
  isOnTrack: boolean;
  safeBunks: number;
  classesNeededToRecover: number;
}

export interface SubjectAttendanceBreakdown {
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  accentColor: string;
  targetPercentage: number;
  overall: AttendanceMetrics;
  theory: AttendanceMetrics;
  practical: AttendanceMetrics;
}

export interface OverallAttendanceReport {
  filter: AttendanceCalculationFilter;
  overall: AttendanceMetrics;
  theory: AttendanceMetrics;
  practical: AttendanceMetrics;
  subjects: SubjectAttendanceBreakdown[];
  pendingSessions: AttendanceEngineSession[];
}

export function normalizeAttendanceStatus(status: unknown): AttendanceStatus {
  if (typeof status !== "string") return "NOT_MARKED";
  const upper = status.trim().toUpperCase();
  if (upper === "PRESENT") return "PRESENT";
  if (upper === "ABSENT") return "ABSENT";
  if (
    upper === "CANCELLED" ||
    upper === "CANCELED" ||
    upper === "NO_CLASS" ||
    upper === "NO CLASS"
  ) {
    return "CANCELLED";
  }
  return "NOT_MARKED";
}

export function isPracticalSession(
  session: Pick<AttendanceEngineSession, "slotType">,
): boolean {
  return normalizeSlotType(session.slotType) === "lab";
}

export function filterEngineSessions(
  sessions: readonly AttendanceEngineSession[],
  filter: AttendanceCalculationFilter = {},
): AttendanceEngineSession[] {
  const { startDate, endDate, category = "ALL", subjectId } = filter;

  if (startDate && endDate && startDate > endDate) return [];

  return sessions.filter((session) => {
    if (subjectId && session.subjectId !== subjectId) return false;
    if (startDate && session.date < startDate) return false;
    if (endDate && session.date > endDate) return false;
    if (category === "PRACTICAL" && !isPracticalSession(session)) return false;
    if (category === "THEORY" && isPracticalSession(session)) return false;
    return true;
  });
}

function roundPercentage(
  presentCount: number,
  totalEligibleSessions: number,
): number {
  if (totalEligibleSessions <= 0) return 0;
  return Number(((presentCount / totalEligibleSessions) * 100).toFixed(2));
}

function computeRecoveryMetrics(
  presentCount: number,
  totalEligibleSessions: number,
  targetPercentage: number,
): { isOnTrack: boolean; safeBunks: number; classesNeededToRecover: number } {
  const clampedTarget = Math.min(Math.max(targetPercentage, 1), 100);
  if (totalEligibleSessions <= 0) {
    return { isOnTrack: true, safeBunks: 0, classesNeededToRecover: 0 };
  }

  const percentage = roundPercentage(presentCount, totalEligibleSessions);
  const targetRatio = clampedTarget / 100;
  const isOnTrack = percentage >= clampedTarget;

  const safeBunks = isOnTrack
    ? Math.max(
        0,
        Math.floor(presentCount / targetRatio - totalEligibleSessions),
      )
    : 0;

  const classesNeededToRecover =
    !isOnTrack && targetRatio < 1
      ? Math.max(
          0,
          Math.ceil(
            (targetRatio * totalEligibleSessions - presentCount) /
              (1 - targetRatio),
          ),
        )
      : 0;

  return { isOnTrack, safeBunks, classesNeededToRecover };
}

export function calculateAttendanceMetrics(
  sessions: readonly AttendanceEngineSession[],
  options: {
    targetPercentage?: number;
    filter?: AttendanceCalculationFilter;
  } = {},
): AttendanceMetrics {
  const targetPercentage = Math.min(
    Math.max(options.targetPercentage ?? DEFAULT_ATTENDANCE_TARGET, 1),
    100,
  );
  const filtered = options.filter
    ? filterEngineSessions(sessions, options.filter)
    : sessions;

  let presentCount = 0;
  let absentCount = 0;
  let cancelledCount = 0;
  let pendingCount = 0;

  for (const session of filtered) {
    switch (normalizeAttendanceStatus(session.status)) {
      case "PRESENT":
        presentCount += 1;
        break;
      case "ABSENT":
        absentCount += 1;
        break;
      case "CANCELLED":
        cancelledCount += 1;
        break;
      case "NOT_MARKED":
        pendingCount += 1;
        break;
    }
  }

  const totalEligibleSessions = presentCount + absentCount;
  const hasEligibleSessions = totalEligibleSessions > 0;
  const percentage = roundPercentage(presentCount, totalEligibleSessions);
  const recovery = computeRecoveryMetrics(
    presentCount,
    totalEligibleSessions,
    targetPercentage,
  );

  return {
    percentage,
    hasEligibleSessions,
    presentCount,
    absentCount,
    cancelledCount,
    pendingCount,
    totalEligibleSessions,
    targetPercentage,
    isOnTrack: recovery.isOnTrack,
    safeBunks: recovery.safeBunks,
    classesNeededToRecover: recovery.classesNeededToRecover,
  };
}

export function calculateSubjectAttendance(
  sessions: readonly AttendanceEngineSession[],
  subjectId: string,
  options: {
    subjectCode?: string;
    subjectName?: string;
    accentColor?: string;
    targetPercentage?: number;
    filter?: Omit<AttendanceCalculationFilter, "subjectId">;
  } = {},
): SubjectAttendanceBreakdown {
  const baseFilter = options.filter ?? {};
  const subjectSessions = filterEngineSessions(sessions, {
    ...baseFilter,
    subjectId,
  });

  const inferredCode =
    options.subjectCode ??
    subjectSessions.find((s) => s.subjectCode)?.subjectCode ??
    subjectId;
  const inferredName =
    options.subjectName ??
    subjectSessions.find((s) => s.subjectName)?.subjectName ??
    inferredCode;
  const targetPercentage =
    options.targetPercentage ??
    subjectSessions.find((s) => s.targetPercentage !== undefined)
      ?.targetPercentage ??
    DEFAULT_ATTENDANCE_TARGET;

  const overall = calculateAttendanceMetrics(subjectSessions, {
    targetPercentage,
  });
  const theory = calculateAttendanceMetrics(
    filterEngineSessions(subjectSessions, { category: "THEORY" }),
    { targetPercentage },
  );
  const practical = calculateAttendanceMetrics(
    filterEngineSessions(subjectSessions, { category: "PRACTICAL" }),
    { targetPercentage },
  );

  return {
    subjectId,
    subjectCode: inferredCode,
    subjectName: inferredName,
    accentColor: options.accentColor ?? "#285900",
    targetPercentage,
    overall,
    theory,
    practical,
  };
}

export function calculateOverallAttendanceReport(params: {
  sessions: readonly AttendanceEngineSession[];
  subjects?: readonly Pick<
    Subject,
    "id" | "code" | "name" | "color" | "targetPercentage"
  >[];
  filter?: AttendanceCalculationFilter;
  defaultTargetPercentage?: number;
}): OverallAttendanceReport {
  const filter = params.filter ?? {};
  const defaultTarget =
    params.defaultTargetPercentage ?? DEFAULT_ATTENDANCE_TARGET;
  const filteredSessions = filterEngineSessions(params.sessions, filter);

  const overall = calculateAttendanceMetrics(filteredSessions, {
    targetPercentage: defaultTarget,
  });

  const theory = calculateAttendanceMetrics(
    filterEngineSessions(filteredSessions, { category: "THEORY" }),
    { targetPercentage: defaultTarget },
  );

  const practical = calculateAttendanceMetrics(
    filterEngineSessions(filteredSessions, { category: "PRACTICAL" }),
    { targetPercentage: defaultTarget },
  );

  const subjectMetaMap = new Map<
    string,
    { code: string; name: string; color: string; targetPercentage: number }
  >();

  for (const sub of params.subjects ?? []) {
    subjectMetaMap.set(sub.id, {
      code: sub.code,
      name: sub.name,
      color: sub.color,
      targetPercentage: sub.targetPercentage ?? defaultTarget,
    });
  }

  for (const session of filteredSessions) {
    if (!subjectMetaMap.has(session.subjectId)) {
      subjectMetaMap.set(session.subjectId, {
        code: session.subjectCode ?? session.subjectId,
        name: session.subjectName ?? session.subjectCode ?? session.subjectId,
        color: "#285900",
        targetPercentage: session.targetPercentage ?? defaultTarget,
      });
    }
  }

  const subjects: SubjectAttendanceBreakdown[] = [];
  for (const [subjectId, meta] of subjectMetaMap.entries()) {
    if (filter.subjectId && filter.subjectId !== subjectId) continue;
    subjects.push(
      calculateSubjectAttendance(filteredSessions, subjectId, {
        subjectCode: meta.code,
        subjectName: meta.name,
        accentColor: meta.color,
        targetPercentage: meta.targetPercentage,
      }),
    );
  }

  const pendingSessions = filteredSessions.filter(
    (s) => s.status === "NOT_MARKED",
  );

  return {
    filter,
    overall,
    theory,
    practical,
    subjects,
    pendingSessions,
  };
}

export function computeSemesterLookbackDays(
  anchorDateISO: ISODateString,
  semesterStartDate?: ISODateString,
  fallbackDays = 30,
  maxDays = 365,
): number {
  if (!semesterStartDate) return fallbackDays;
  const startMs = Date.parse(`${semesterStartDate}T00:00:00Z`);
  const anchorMs = Date.parse(`${anchorDateISO}T00:00:00Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(anchorMs) || anchorMs < startMs) {
    return 0;
  }
  const inclusiveDays = Math.ceil((anchorMs - startMs) / 86400000) + 1;
  return Math.min(maxDays, Math.max(0, inclusiveDays));
}

export function buildEngineSessionsFromSchedule(params: {
  attendanceRecords: readonly AttendanceRecord[];
  slots: readonly TimetableSlot[];
  subjects: readonly Subject[];
  holidays?: readonly AcademicHoliday[];
  exceptions?: readonly TimetableException[];
  anchorDateISO: ISODateString;
  lookbackDays?: number;
  semesterStartDate?: ISODateString;
  semesters?: readonly Semester[];
  filters?: ScheduleFilterOptions;
}): AttendanceEngineSession[] {
  const filters = params.filters ?? {};
  const subjectMap = new Map(params.subjects.map((s) => [s.id, s]));
  const slotMap = new Map(params.slots.map((s) => [s.id, s]));
  const activeSemesters = (params.semesters ?? []).filter((s) => !s.deletedAt);
  const semesterById = new Map(activeSemesters.map((s) => [s.id, s]));
  const holidaysByDate = new Map<string, AcademicHoliday[]>();
  for (const holiday of params.holidays ?? []) {
    if (holiday.deletedAt) continue;
    const bucket = holidaysByDate.get(holiday.date);
    if (bucket) {
      bucket.push(holiday);
    } else {
      holidaysByDate.set(holiday.date, [holiday]);
    }
  }

  const seenKeys = new Set<string>();
  const combined: AttendanceEngineSession[] = [];

  // Deduplicate attendanceRecords by (date, slotId) keeping highest revision/timestamp
  // so duplicate records can never double-count or disagree with buildDailyRecordStatusMap.
  const dedupedRecords = new Map<string, AttendanceRecord>();
  for (const rec of params.attendanceRecords) {
    if (rec.deletedAt) continue;
    if (params.semesterStartDate && rec.date < params.semesterStartDate) continue;
    const recSemester = semesterById.get(rec.semesterId);
    if (
      recSemester &&
      (rec.date < recSemester.startDate ||
        (recSemester.endDate && rec.date > recSemester.endDate))
    ) {
      continue;
    }
    const key = `${rec.date}__${rec.slotId}`;
    const prev = dedupedRecords.get(key);
    if (!prev) {
      dedupedRecords.set(key, rec);
      continue;
    }
    const prevRev = prev.revision ?? 1;
    const recRev = rec.revision ?? 1;
    if (
      recRev > prevRev ||
      (recRev === prevRev && (rec.updatedAt ?? rec.markedAt) >= (prev.updatedAt ?? prev.markedAt))
    ) {
      dedupedRecords.set(key, rec);
    }
  }

  for (const rec of dedupedRecords.values()) {
    const key = `${rec.date}__${rec.slotId}`;
    seenKeys.add(key);
    const subject = subjectMap.get(rec.subjectId);
    const slot = slotMap.get(rec.slotId);
    if (slot && !slotMatchesCohortFilter(slot, filters)) continue;

    const dateHolidays = holidaysByDate.get(rec.date);
    const recordHoliday = dateHolidays?.find(
      (h) => !h.semesterId || !rec.semesterId || h.semesterId === rec.semesterId,
    );

    combined.push({
      id: rec.id,
      slotId: rec.slotId,
      subjectId: rec.subjectId,
      subjectCode: rec.subjectCode ?? subject?.code,
      subjectName: rec.subjectName ?? subject?.name,
      date: rec.date,
      startTime: rec.startTime ?? slot?.startTime,
      endTime: rec.endTime ?? slot?.endTime,
      room: slot?.room,
      batch: slot?.batch,
      status: recordHoliday ? "CANCELLED" : normalizeAttendanceStatus(rec.status),
      slotType: normalizeSlotType(rec.slotType ?? slot?.slotType),
      targetPercentage: subject?.targetPercentage,
    });
  }

  const slotsByDay = new Map<number, TimetableSlot[]>();
  for (const slot of params.slots) {
    if (
      slot.deletedAt ||
      slot.isVerified === false ||
      !slotMatchesCohortFilter(slot, filters)
    ) {
      continue;
    }
    const bucket = slotsByDay.get(slot.dayOfWeek);
    if (bucket) {
      bucket.push(slot);
    } else {
      slotsByDay.set(slot.dayOfWeek, [slot]);
    }
  }

  const exceptionsByDate = new Map<string, TimetableException[]>();
  for (const ex of params.exceptions ?? []) {
    if (ex.deletedAt) continue;
    const bucket = exceptionsByDate.get(ex.date);
    if (bucket) {
      bucket.push(ex);
    } else {
      exceptionsByDate.set(ex.date, [ex]);
    }
  }

  const activeFallbackSemester = activeSemesters.find((s) => s.isActive);
  const lookback = params.lookbackDays ?? 7;

  for (let offset = 0; offset <= lookback; offset += 1) {
    const dateISO = shiftISODate(params.anchorDateISO, -offset);
    if (params.semesterStartDate && dateISO < params.semesterStartDate) break;

    const dayHolidays = holidaysByDate.get(dateISO);
    if (dayHolidays && dayHolidays.length > 0) {
      const matchingSemester =
        activeSemesters.find(
          (s) => s.isActive && dateISO >= s.startDate && dateISO <= s.endDate,
        ) ??
        activeSemesters.find(
          (s) => dateISO >= s.startDate && dateISO <= s.endDate,
        ) ??
        activeFallbackSemester;

      if (
        getApplicableHolidayForDate(
          dayHolidays,
          dateISO,
          matchingSemester?.id,
        )
      ) {
        continue;
      }
    }

    const dayOfWeek = getCurrentDayOfWeek(parseISODateLocal(dateISO));
    const daySlots = slotsByDay.get(dayOfWeek);
    const dayExceptions = exceptionsByDate.get(dateISO);
    if (!daySlots && !dayExceptions) continue;

    let exceptionBySlotId: Map<string, TimetableException> | undefined;
    let extraExceptions: TimetableException[] | undefined;

    if (dayExceptions) {
      for (const ex of dayExceptions) {
        if (ex.type === "extra") {
          (extraExceptions ??= []).push(ex);
        } else if (ex.slotId) {
          (exceptionBySlotId ??= new Map()).set(ex.slotId, ex);
        }
      }
    }

    if (daySlots) {
      for (const slot of daySlots) {
        if (!isSlotEffectiveOnDate(slot, dateISO, semesterById)) {
          continue;
        }
        const key = `${dateISO}__${slot.id}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);

        const exception = exceptionBySlotId?.get(slot.id);
        if (exception?.type === "cancelled") continue;

        const subject = subjectMap.get(exception?.subjectId ?? slot.subjectId);
        combined.push({
          id: `pending__${key}`,
          slotId: slot.id,
          subjectId: subject?.id ?? slot.subjectId,
          subjectCode: subject?.code ?? "",
          subjectName: subject?.name ?? "Scheduled Session",
          date: dateISO,
          startTime: exception?.newStartTime ?? slot.startTime,
          endTime: exception?.newEndTime ?? slot.endTime,
          room: exception?.newRoom ?? slot.room,
          batch: exception?.batch ?? slot.batch,
          status: "NOT_MARKED",
          slotType: normalizeSlotType(exception?.slotType ?? slot.slotType),
          targetPercentage: subject?.targetPercentage,
        });
      }
    }

    if (extraExceptions) {
      for (const extra of extraExceptions) {
        if (
          !slotMatchesCohortFilter(
            { division: extra.division, batch: extra.batch },
            filters,
          )
        ) {
          continue;
        }
        const key = `${dateISO}__${extra.id}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);

        const subject = extra.subjectId
          ? subjectMap.get(extra.subjectId)
          : undefined;
        combined.push({
          id: `pending__${key}`,
          slotId: extra.id,
          subjectId: subject?.id ?? extra.subjectId ?? extra.id,
          subjectCode: subject?.code ?? "EXTRA",
          subjectName: subject?.name ?? extra.reason ?? "Extra Class",
          date: dateISO,
          startTime: extra.newStartTime,
          endTime: extra.newEndTime,
          room: extra.newRoom,
          batch: extra.batch,
          status: "NOT_MARKED",
          slotType: normalizeSlotType(extra.slotType),
          targetPercentage: subject?.targetPercentage,
        });
      }
    }
  }

  return combined;
}
