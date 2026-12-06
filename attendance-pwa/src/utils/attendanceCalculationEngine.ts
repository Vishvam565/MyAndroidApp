import { DEFAULT_ATTENDANCE_TARGET } from '@/constants';
import type {
  AcademicHoliday,
  AttendanceRecord,
  AttendanceStatus,
  ISODateString,
  Subject,
  TimetableException,
  TimetableSlot,
} from '@/types';

import { buildDailySchedule, parseISODateLocal, shiftISODate } from './scheduleEngine';

export type SessionCategoryFilter = 'ALL' | 'THEORY' | 'PRACTICAL';

export interface AttendanceEngineSession {
  id?: string;
  subjectId: string;
  subjectCode?: string;
  subjectName?: string;
  date: ISODateString;
  status: AttendanceStatus;
  slotType?: 'lecture' | 'lab' | 'tutorial';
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

export function isPracticalSession(session: Pick<AttendanceEngineSession, 'slotType'>): boolean {
  return session.slotType === 'lab';
}

export function filterEngineSessions(
  sessions: readonly AttendanceEngineSession[],
  filter: AttendanceCalculationFilter = {},
): AttendanceEngineSession[] {
  const { startDate, endDate, category = 'ALL', subjectId } = filter;

  if (startDate && endDate && startDate > endDate) {
    return [];
  }

  return sessions.filter((session) => {
    if (subjectId && session.subjectId !== subjectId) {
      return false;
    }
    if (startDate && session.date < startDate) {
      return false;
    }
    if (endDate && session.date > endDate) {
      return false;
    }
    if (category === 'PRACTICAL' && !isPracticalSession(session)) {
      return false;
    }
    if (category === 'THEORY' && isPracticalSession(session)) {
      return false;
    }
    return true;
  });
}

function roundPercentage(presentCount: number, totalEligibleSessions: number): number {
  if (totalEligibleSessions <= 0) {
    return 0;
  }
  return Number(((presentCount / totalEligibleSessions) * 100).toFixed(2));
}

function computeRecoveryMetrics(
  presentCount: number,
  totalEligibleSessions: number,
  targetPercentage: number,
): { isOnTrack: boolean; safeBunks: number; classesNeededToRecover: number } {
  const clampedTarget = Math.min(Math.max(targetPercentage, 1), 100);
  if (totalEligibleSessions <= 0) {
    return {
      isOnTrack: true,
      safeBunks: 0,
      classesNeededToRecover: 0,
    };
  }

  const percentage = roundPercentage(presentCount, totalEligibleSessions);
  const targetRatio = clampedTarget / 100;
  const isOnTrack = percentage >= clampedTarget;

  const safeBunks = isOnTrack
    ? Math.max(0, Math.floor(presentCount / targetRatio - totalEligibleSessions))
    : 0;

  const classesNeededToRecover =
    !isOnTrack && targetRatio < 1
      ? Math.max(
          0,
          Math.ceil((targetRatio * totalEligibleSessions - presentCount) / (1 - targetRatio)),
        )
      : 0;

  return { isOnTrack, safeBunks, classesNeededToRecover };
}

/**
 * Pure Attendance Calculation Engine.
 * - Formula: Present / (Present + Absent) * 100
 * - Strictly excludes CANCELLED and NOT_MARKED from denominator and numerator
 * - Exposes pending (NOT_MARKED) and cancelled counts separately
 * - Avoids division by zero (returns percentage: 0 and hasEligibleSessions: false)
 */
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
  const filtered = options.filter ? filterEngineSessions(sessions, options.filter) : sessions;

  let presentCount = 0;
  let absentCount = 0;
  let cancelledCount = 0;
  let pendingCount = 0;

  for (const session of filtered) {
    switch (session.status) {
      case 'PRESENT':
        presentCount += 1;
        break;
      case 'ABSENT':
        absentCount += 1;
        break;
      case 'CANCELLED':
        cancelledCount += 1;
        break;
      case 'NOT_MARKED':
        pendingCount += 1;
        break;
    }
  }

  const totalEligibleSessions = presentCount + absentCount;
  const hasEligibleSessions = totalEligibleSessions > 0;
  const percentage = roundPercentage(presentCount, totalEligibleSessions);
  const recovery = computeRecoveryMetrics(presentCount, totalEligibleSessions, targetPercentage);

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
    targetPercentage?: number;
    filter?: Omit<AttendanceCalculationFilter, 'subjectId'>;
  } = {},
): SubjectAttendanceBreakdown {
  const baseFilter = options.filter ?? {};
  const subjectSessions = filterEngineSessions(sessions, { ...baseFilter, subjectId });

  const inferredCode =
    options.subjectCode ?? subjectSessions.find((s) => s.subjectCode)?.subjectCode ?? subjectId;
  const inferredName =
    options.subjectName ?? subjectSessions.find((s) => s.subjectName)?.subjectName ?? inferredCode;
  const targetPercentage =
    options.targetPercentage ??
    subjectSessions.find((s) => s.targetPercentage !== undefined)?.targetPercentage ??
    DEFAULT_ATTENDANCE_TARGET;

  const overall = calculateAttendanceMetrics(subjectSessions, { targetPercentage });
  const theory = calculateAttendanceMetrics(
    filterEngineSessions(subjectSessions, { category: 'THEORY' }),
    { targetPercentage },
  );
  const practical = calculateAttendanceMetrics(
    filterEngineSessions(subjectSessions, { category: 'PRACTICAL' }),
    { targetPercentage },
  );

  return {
    subjectId,
    subjectCode: inferredCode,
    subjectName: inferredName,
    targetPercentage,
    overall,
    theory,
    practical,
  };
}

/**
 * Computes overall, theory, practical, and per-subject attendance from actual session counts.
 * Never averages subject percentages to compute overall attendance.
 */
export function calculateOverallAttendanceReport(params: {
  sessions: readonly AttendanceEngineSession[];
  subjects?: readonly Pick<Subject, 'id' | 'code' | 'name' | 'targetPercentage'>[];
  filter?: AttendanceCalculationFilter;
  defaultTargetPercentage?: number;
}): OverallAttendanceReport {
  const filter = params.filter ?? {};
  const defaultTarget = params.defaultTargetPercentage ?? DEFAULT_ATTENDANCE_TARGET;
  const filteredSessions = filterEngineSessions(params.sessions, filter);

  const overall = calculateAttendanceMetrics(filteredSessions, {
    targetPercentage: defaultTarget,
  });

  const theory = calculateAttendanceMetrics(
    filterEngineSessions(filteredSessions, { category: 'THEORY' }),
    { targetPercentage: defaultTarget },
  );

  const practical = calculateAttendanceMetrics(
    filterEngineSessions(filteredSessions, { category: 'PRACTICAL' }),
    { targetPercentage: defaultTarget },
  );

  const subjectMetaMap = new Map<
    string,
    { code: string; name: string; targetPercentage: number }
  >();

  for (const sub of params.subjects ?? []) {
    subjectMetaMap.set(sub.id, {
      code: sub.code,
      name: sub.name,
      targetPercentage: sub.targetPercentage ?? defaultTarget,
    });
  }

  for (const session of filteredSessions) {
    if (!subjectMetaMap.has(session.subjectId)) {
      subjectMetaMap.set(session.subjectId, {
        code: session.subjectCode ?? session.subjectId,
        name: session.subjectName ?? session.subjectCode ?? session.subjectId,
        targetPercentage: session.targetPercentage ?? defaultTarget,
      });
    }
  }

  const subjects: SubjectAttendanceBreakdown[] = [];
  for (const [subjectId, meta] of subjectMetaMap.entries()) {
    if (filter.subjectId && filter.subjectId !== subjectId) {
      continue;
    }
    subjects.push(
      calculateSubjectAttendance(filteredSessions, subjectId, {
        subjectCode: meta.code,
        subjectName: meta.name,
        targetPercentage: meta.targetPercentage,
      }),
    );
  }

  const pendingSessions = filteredSessions.filter((s) => s.status === 'NOT_MARKED');

  return {
    filter,
    overall,
    theory,
    practical,
    subjects,
    pendingSessions,
  };
}

/**
 * Merges saved AttendanceRecords with any un-marked (pending) scheduled classes
 * across a date window so the engine sees both marked history and pending sessions
 * without duplicating any session.
 */
export function buildEngineSessionsFromSchedule(params: {
  attendanceRecords: readonly AttendanceRecord[];
  slots: readonly TimetableSlot[];
  subjects: readonly Subject[];
  holidays?: readonly AcademicHoliday[];
  exceptions?: readonly TimetableException[];
  anchorDateISO: ISODateString;
  lookbackDays?: number;
  semesterStartDate?: ISODateString;
}): AttendanceEngineSession[] {
  const subjectMap = new Map(params.subjects.map((s) => [s.id, s]));
  const slotMap = new Map(params.slots.map((s) => [s.id, s]));
  const seenKeys = new Set<string>();
  const combined: AttendanceEngineSession[] = [];

  for (const rec of params.attendanceRecords) {
    const key = `${rec.date}__${rec.slotId}`;
    seenKeys.add(key);
    const subject = subjectMap.get(rec.subjectId);
    const slot = slotMap.get(rec.slotId);

    combined.push({
      id: rec.id,
      subjectId: rec.subjectId,
      subjectCode: rec.subjectCode ?? subject?.code,
      subjectName: rec.subjectName ?? subject?.name,
      date: rec.date,
      status: rec.status,
      slotType: rec.slotType ?? slot?.slotType ?? 'lecture',
      targetPercentage: subject?.targetPercentage,
    });
  }

  const lookback = params.lookbackDays ?? 7;
  for (let offset = 0; offset <= lookback; offset += 1) {
    const dateISO = shiftISODate(params.anchorDateISO, -offset);
    if (params.semesterStartDate && dateISO < params.semesterStartDate) {
      break;
    }

    const summary = buildDailySchedule({
      targetDate: parseISODateLocal(dateISO),
      slots: params.slots,
      subjects: params.subjects,
      holidays: params.holidays,
      exceptions: params.exceptions,
      attendanceRecords: params.attendanceRecords,
    });

    if (summary.holiday) {
      continue;
    }

    for (const cls of summary.classes) {
      const slotKey = cls.slotId ?? cls.id;
      const key = `${dateISO}__${slotKey}`;
      if (seenKeys.has(key)) {
        continue;
      }
      seenKeys.add(key);

      if (cls.status === 'cancelled') {
        continue;
      }

      const subject = subjectMap.get(cls.subjectId);
      combined.push({
        id: `pending__${key}`,
        subjectId: cls.subjectId,
        subjectCode: cls.subjectCode,
        subjectName: cls.subjectName,
        date: dateISO,
        status: 'NOT_MARKED',
        slotType: cls.slotType,
        targetPercentage: subject?.targetPercentage,
      });
    }
  }

  return combined;
}
