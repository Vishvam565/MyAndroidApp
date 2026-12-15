import { DEFAULT_ATTENDANCE_TARGET, SUBJECT_COLORS } from "../constants/app";
import type {
  AppPersistedState,
  ISODateString,
  ParsedTimetableRecord,
  Semester,
  SlotType,
  StudentProfile,
  Subject,
  TimetableCommitMode,
  TimetableSlot,
} from "../types/domain";
import {
  cleanCohortToken,
  normalizeMultiBatchInput,
  normalizeSlotType,
} from "./cohortFilters";
import { getTodayISODate, shiftISODate } from "./date";
import { isValidIsoDateString } from "./holidayEngine";

export interface CommitTimetableOptions {
  mode?: TimetableCommitMode;
  effectiveDate?: ISODateString;
  replaceExisting?: boolean;
  nowISO?: string;
}

export interface CommitTimetableResult {
  nextState: AppPersistedState;
  savedSlotCount: number;
  versionNumber: number;
  mode: TimetableCommitMode;
  effectiveDate?: ISODateString;
}

function makeEntityId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function ensureSemesterFromState(
  state: AppPersistedState,
  profile: StudentProfile | null,
  now: string,
  todayISO: ISODateString,
): Semester {
  const existing =
    state.semesters.find((s) => !s.deletedAt && s.isActive) ??
    state.semesters.find((s) => !s.deletedAt) ??
    state.semesters[0];
  if (existing) return existing;

  return {
    id: makeEntityId("sem"),
    name: profile
      ? `${profile.semester} • ${profile.academicYear}`
      : "Current Semester",
    startDate: todayISO,
    endDate: shiftISODate(todayISO, 150),
    isActive: true,
    createdAt: now,
    updatedAt: now,
  };
}

export function normalizeCommitOptions(
  replaceExistingOrOptions?: boolean | CommitTimetableOptions,
): { mode: TimetableCommitMode; effectiveDate?: ISODateString; nowISO?: string } {
  if (typeof replaceExistingOrOptions === "boolean") {
    return {
      mode: replaceExistingOrOptions ? "replace" : "append",
    };
  }
  const opts = replaceExistingOrOptions ?? {};
  const mode: TimetableCommitMode =
    opts.mode ?? (opts.replaceExisting ? "replace" : "append");
  const effectiveDate =
    opts.effectiveDate && isValidIsoDateString(opts.effectiveDate)
      ? opts.effectiveDate
      : undefined;
  return {
    mode,
    effectiveDate,
    nowISO: opts.nowISO,
  };
}

export function getLatestTimetableVersion(
  slots: readonly TimetableSlot[],
): number {
  let maxVersion = 1;
  for (const slot of slots) {
    if (slot.deletedAt) continue;
    const v = slot.timetableVersion ?? 1;
    if (v > maxVersion) maxVersion = v;
  }
  return maxVersion;
}

export function listTimetableVersions(
  slots: readonly TimetableSlot[],
): {
  version: number;
  effectiveFrom?: ISODateString;
  effectiveTo?: ISODateString;
  slotCount: number;
  isCurrent: boolean;
}[] {
  const active = slots.filter((s) => !s.deletedAt);
  if (active.length === 0) return [];
  const latest = getLatestTimetableVersion(active);
  const byVersion = new Map<
    number,
    {
      version: number;
      effectiveFrom?: ISODateString;
      effectiveTo?: ISODateString;
      slotCount: number;
    }
  >();

  for (const slot of active) {
    const version = slot.timetableVersion ?? 1;
    const existing = byVersion.get(version);
    if (!existing) {
      byVersion.set(version, {
        version,
        effectiveFrom: slot.effectiveFrom,
        effectiveTo: slot.effectiveTo,
        slotCount: 1,
      });
    } else {
      existing.slotCount += 1;
      if (
        slot.effectiveFrom &&
        (!existing.effectiveFrom || slot.effectiveFrom < existing.effectiveFrom)
      ) {
        existing.effectiveFrom = slot.effectiveFrom;
      }
      if (
        slot.effectiveTo &&
        (!existing.effectiveTo || slot.effectiveTo > existing.effectiveTo)
      ) {
        existing.effectiveTo = slot.effectiveTo;
      }
    }
  }

  return Array.from(byVersion.values())
    .sort((a, b) => b.version - a.version)
    .map((entry) => ({
      ...entry,
      isCurrent: entry.version === latest,
    }));
}

export function mapSessionTypeToSlotType(
  sessionType: ParsedTimetableRecord["sessionType"],
): SlotType {
  if (sessionType === "practical") return "lab";
  if (sessionType === "tutorial") return "tutorial";
  if (sessionType === "activity") return "activity";
  return normalizeSlotType(sessionType);
}

/**
 * Applies parsed/manual timetable records to AppPersistedState safely:
 * - "append": adds to the current active version while preserving existing slots/subjects/attendance.
 * - "replace": replaces the current active draft version while preserving historical versions and attendance records.
 * - "revision": creates a new timetable version starting on effectiveDate, closing previous active slots on dayBefore,
 *   never overwriting historical attendance records or past-date schedules.
 */
export function commitTimetableDraftToState(
  prev: AppPersistedState,
  records: readonly ParsedTimetableRecord[],
  replaceExistingOrOptions?: boolean | CommitTimetableOptions,
): CommitTimetableResult {
  const now =
    (typeof replaceExistingOrOptions === "object"
      ? replaceExistingOrOptions?.nowISO
      : undefined) ?? new Date().toISOString();
  const todayISO = getTodayISODate();
  const { mode, effectiveDate: requestedEffectiveDate } = normalizeCommitOptions(
    replaceExistingOrOptions,
  );
  const semester = ensureSemesterFromState(prev, prev.profile, now, todayISO);
  const semesters = prev.semesters.length > 0 ? prev.semesters : [semester];

  const hasExistingActiveSlots = prev.slots.some((s) => !s.deletedAt);
  const currentLatestVersion = getLatestTimetableVersion(prev.slots);

  const effectiveMode: TimetableCommitMode =
    mode === "revision" && !hasExistingActiveSlots ? "append" : mode;

  const revisionEffectiveDate =
    effectiveMode === "revision"
      ? requestedEffectiveDate ?? todayISO
      : undefined;

  const targetVersionNumber =
    effectiveMode === "revision"
      ? currentLatestVersion + 1
      : currentLatestVersion;

  // Determine which existing slots stay in state.
  let preservedSlots: TimetableSlot[];
  let reusableCandidateSlots: TimetableSlot[] = [];
  let activeDraftEffectiveFrom: ISODateString | undefined;

  if (effectiveMode === "revision" && revisionEffectiveDate) {
    const dayBefore = shiftISODate(revisionEffectiveDate, -1);
    preservedSlots = [];
    for (const slot of prev.slots) {
      if (slot.deletedAt) continue;
      // If a slot only belonged to dates strictly >= revisionEffectiveDate (re-saving same-date revision), supersede it.
      if (slot.effectiveFrom && slot.effectiveFrom >= revisionEffectiveDate) {
        continue;
      }
      const nextEffectiveTo =
        slot.effectiveTo && slot.effectiveTo < dayBefore
          ? slot.effectiveTo
          : dayBefore;
      preservedSlots.push({
        ...slot,
        effectiveTo: nextEffectiveTo,
        updatedAt: slot.effectiveTo === nextEffectiveTo ? slot.updatedAt : now,
      });
    }
    activeDraftEffectiveFrom = revisionEffectiveDate;
  } else if (effectiveMode === "replace") {
    // Keep closed historical versions if version > 1 existed; only replace the latest active version.
    const historicalClosedSlots =
      currentLatestVersion > 1
        ? prev.slots.filter(
            (s) => !s.deletedAt && (s.timetableVersion ?? 1) < currentLatestVersion,
          )
        : [];
    reusableCandidateSlots = prev.slots.filter(
      (s) =>
        !s.deletedAt &&
        (currentLatestVersion === 1 ||
          (s.timetableVersion ?? 1) === currentLatestVersion),
    );
    activeDraftEffectiveFrom = reusableCandidateSlots.find(
      (s) => Boolean(s.effectiveFrom),
    )?.effectiveFrom;
    preservedSlots = [...historicalClosedSlots];
  } else {
    // "append": keep all active slots and attach any matching active version window.
    preservedSlots = prev.slots.filter((s) => !s.deletedAt);
    if (currentLatestVersion > 1) {
      activeDraftEffectiveFrom = preservedSlots.find(
        (s) => (s.timetableVersion ?? 1) === currentLatestVersion && s.effectiveFrom,
      )?.effectiveFrom;
    }
  }

  // Preserve subjects referenced by attendance records or preserved slots so historical records never lose metadata.
  const referencedSubjectIds = new Set<string>();
  for (const att of prev.attendanceRecords) {
    if (!att.deletedAt) referencedSubjectIds.add(att.subjectId);
  }
  for (const slot of preservedSlots) {
    referencedSubjectIds.add(slot.subjectId);
  }

  const nextSubjects: Subject[] =
    effectiveMode === "replace"
      ? prev.subjects.filter(
          (s) => !s.deletedAt && referencedSubjectIds.has(s.id),
        )
      : prev.subjects.filter((s) => !s.deletedAt);

  const nextSlots: TimetableSlot[] = [...preservedSlots];
  const claimedSlotIds = new Set<string>();
  let savedSlotCount = 0;

  for (const rec of records) {
    if (rec.dayOfWeek === null || !rec.startTime || !rec.endTime) {
      continue;
    }

    const code = (
      rec.subjectCode?.trim() ||
      rec.subjectName?.trim().slice(0, 6) ||
      "SUB"
    ).toUpperCase();
    const name = rec.subjectName?.trim() || code;

    let subject = nextSubjects.find(
      (s) =>
        s.code.toUpperCase() === code ||
        s.name.toLowerCase() === name.toLowerCase(),
    );

    if (!subject) {
      const existingPrevSub = prev.subjects.find(
        (s) =>
          !s.deletedAt &&
          (s.code.toUpperCase() === code ||
            s.name.toLowerCase() === name.toLowerCase()),
      );
      subject = existingPrevSub
        ? { ...existingPrevSub, updatedAt: now }
        : {
            id: makeEntityId("sub"),
            semesterId: semester.id,
            code,
            name,
            color: SUBJECT_COLORS[nextSubjects.length % SUBJECT_COLORS.length],
            targetPercentage:
              prev.profile?.defaultTargetPercentage ?? DEFAULT_ATTENDANCE_TARGET,
            instructor: rec.faculty?.trim() || undefined,
            createdAt: now,
            updatedAt: now,
          };
      nextSubjects.push(subject);
    }

    const slotType = mapSessionTypeToSlotType(rec.sessionType);
    const cleanedDivision = rec.division
      ? cleanCohortToken(rec.division, "division")
      : undefined;
    const division = cleanedDivision || prev.profile?.division;
    const normalizedBatch = rec.batch
      ? normalizeMultiBatchInput(rec.batch) ?? undefined
      : undefined;
    const batch =
      normalizedBatch ?? (slotType === "lab" ? prev.profile?.batch : undefined);

    const reusableSlot =
      effectiveMode === "replace"
        ? reusableCandidateSlots.find(
            (s) =>
              !claimedSlotIds.has(s.id) &&
              s.subjectId === subject!.id &&
              s.dayOfWeek === rec.dayOfWeek &&
              s.startTime === rec.startTime &&
              (s.slotType ?? "lecture") === slotType &&
              (s.division ?? "") === (division ?? "") &&
              (s.batch ?? "") === (batch ?? ""),
          )
        : undefined;

    if (reusableSlot) {
      claimedSlotIds.add(reusableSlot.id);
    }

    const versionMetadata: Pick<
      TimetableSlot,
      "effectiveFrom" | "effectiveTo" | "timetableVersion"
    > = {};
    if (effectiveMode === "revision" && revisionEffectiveDate) {
      versionMetadata.effectiveFrom = revisionEffectiveDate;
      versionMetadata.timetableVersion = targetVersionNumber;
    } else if (targetVersionNumber > 1 || activeDraftEffectiveFrom) {
      if (activeDraftEffectiveFrom) {
        versionMetadata.effectiveFrom = activeDraftEffectiveFrom;
      }
      if (targetVersionNumber > 1) {
        versionMetadata.timetableVersion = targetVersionNumber;
      }
    }

    nextSlots.push({
      id: reusableSlot?.id ?? makeEntityId("slot"),
      semesterId: semester.id,
      subjectId: subject.id,
      dayOfWeek: rec.dayOfWeek,
      startTime: rec.startTime,
      endTime: rec.endTime,
      room: rec.room?.trim() || undefined,
      faculty: rec.faculty?.trim() || undefined,
      division,
      batch,
      slotType,
      isVerified: true,
      ...versionMetadata,
      createdAt: reusableSlot?.createdAt ?? now,
      updatedAt: now,
    });
    savedSlotCount += 1;
  }

  return {
    nextState: {
      ...prev,
      semesters,
      subjects: nextSubjects,
      slots: nextSlots,
    },
    savedSlotCount,
    versionNumber: targetVersionNumber,
    mode: effectiveMode,
    effectiveDate: revisionEffectiveDate ?? activeDraftEffectiveFrom,
  };
}

export interface UpdateSubjectDetailsInput {
  subjectId: string;
  code: string;
  name: string;
  instructor?: string;
  nowISO?: string;
}

export interface UpdateSubjectDetailsResult {
  ok: boolean;
  error?: string;
  nextState: AppPersistedState;
}

/**
 * Updates an existing subject's code, name, and optional instructor within its semester,
 * while cascading the corrected code/name to matching non-deleted attendance records.
 */
export function updateSubjectInState(
  prev: AppPersistedState,
  input: UpdateSubjectDetailsInput,
): UpdateSubjectDetailsResult {
  const target = prev.subjects.find(
    (s) => !s.deletedAt && s.id === input.subjectId,
  );
  if (!target) {
    return { ok: false, error: "Subject not found.", nextState: prev };
  }

  const rawCode = input.code.trim().toUpperCase().slice(0, 48);
  const rawName = input.name.trim().slice(0, 180);
  if (!rawCode && !rawName) {
    return {
      ok: false,
      error: "Enter a subject code or subject name.",
      nextState: prev,
    };
  }

  const cleanCode = rawCode || rawName.slice(0, 6).toUpperCase();
  const cleanName = rawName || cleanCode;

  const duplicateInSemester = prev.subjects.find(
    (s) =>
      !s.deletedAt &&
      s.id !== target.id &&
      s.semesterId === target.semesterId &&
      s.code.trim().toUpperCase() === cleanCode,
  );
  if (duplicateInSemester) {
    return {
      ok: false,
      error: `Another subject (${duplicateInSemester.name}) in this semester already uses code ${cleanCode}.`,
      nextState: prev,
    };
  }

  const now = input.nowISO ?? new Date().toISOString();
  const nextInstructor =
    input.instructor !== undefined
      ? input.instructor.trim().slice(0, 120) || undefined
      : target.instructor;

  const codeChanged = target.code !== cleanCode;
  const nameChanged = target.name !== cleanName;
  const instructorChanged = (target.instructor ?? undefined) !== nextInstructor;

  if (!codeChanged && !nameChanged && !instructorChanged) {
    return { ok: true, nextState: prev };
  }

  const nextSubjects = prev.subjects.map((sub) =>
    sub.id === target.id
      ? {
          ...sub,
          code: cleanCode,
          name: cleanName,
          instructor: nextInstructor,
          updatedAt: now,
        }
      : sub,
  );

  const nextAttendanceRecords = prev.attendanceRecords.map((rec) => {
    if (rec.deletedAt || rec.subjectId !== target.id) return rec;
    if (rec.subjectCode === cleanCode && rec.subjectName === cleanName) {
      return rec;
    }
    const prevRev = rec.revision ?? 1;
    return {
      ...rec,
      subjectCode: cleanCode,
      subjectName: cleanName,
      updatedAt: now,
      revision: prevRev + 1,
      baseRevision: prevRev,
    };
  });

  return {
    ok: true,
    nextState: {
      ...prev,
      subjects: nextSubjects,
      attendanceRecords: nextAttendanceRecords,
    },
  };
}
