import type {
  AcademicHoliday,
  AppPersistedState,
  AttendanceRecord,
  AttendanceStatus,
  ISODateString,
  ISOTimestamp,
  Semester,
  SlotType,
  StudentProfile,
  Subject,
  TimetableException,
  TimetableSlot,
} from "../types/domain";
import {
  getAttendanceDedupKey,
  getDeterministicAttendanceId,
  type AttendanceWatermarkEntry,
} from "../services/syncEngine";
import {
  getCurrentDayOfWeek,
  getTodayISODate,
  parseISODateLocal,
  shiftISODate,
} from "./date";

export const HOLIDAY_NOTE_PREFIX = "Holiday: ";
export const DEFAULT_HOLIDAY_TITLE = "Academic Holiday";

export interface HolidaySnapshotRecordBackup {
  recordKey: string;
  id: string;
  semesterId: string;
  subjectId: string;
  slotId: string;
  status: AttendanceStatus;
  slotType?: SlotType;
  startTime?: string;
  endTime?: string;
  subjectCode?: string;
  subjectName?: string;
  notes?: string;
  markedAt: ISOTimestamp;
  createdAt?: ISOTimestamp;
  editCount?: number;
  revision?: number;
  baseRevision?: number;
  lastSyncedRev?: number;
}

export interface HolidayAttendanceSnapshot {
  holidayKey: string;
  holidayId: string;
  semesterId: string;
  date: ISODateString;
  title: string;
  savedAt: ISOTimestamp;
  priorRecords: Record<string, HolidaySnapshotRecordBackup>;
  slotIdsApplied: string[];
}

export interface HolidayScheduledSession {
  slotId: string;
  semesterId: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  slotType: SlotType;
  startTime: string;
  endTime: string;
  isPractical: boolean;
}

export interface HolidayImpactPreview {
  dateISO: ISODateString;
  targetSemester: Semester;
  existingHoliday: AcademicHoliday | null;
  scheduledSessions: HolidayScheduledSession[];
  theoryCount: number;
  practicalCount: number;
  existingMarkedSessions: {
    slotId: string;
    subjectCode: string;
    subjectName: string;
    slotType: SlotType;
    status: AttendanceStatus;
  }[];
}

function norm(value: string | undefined): string {
  return (value ?? "").trim().toUpperCase();
}

export function isValidIsoDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [yStr, mStr, dStr] = value.split("-");
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const parsed = new Date(year, month - 1, day);
  return (
    parsed.getFullYear() === year &&
    parsed.getMonth() === month - 1 &&
    parsed.getDate() === day
  );
}

export function getHolidayKey(
  semesterId: string,
  dateISO: ISODateString,
): string {
  return `${semesterId}__${dateISO}`;
}

export function getDeterministicHolidayId(
  semesterId: string,
  dateISO: ISODateString,
): string {
  const safeSem = (semesterId || "sem").replace(/[^a-zA-Z0-9_-]/g, "_");
  const raw = `hol_${safeSem}_${dateISO}`;
  return raw.length <= 128 ? raw : raw.slice(0, 128);
}

export function buildHolidayNote(title: string): string {
  const clean = title.trim() || DEFAULT_HOLIDAY_TITLE;
  return `${HOLIDAY_NOTE_PREFIX}${clean}`.slice(0, 500);
}

export function isHolidayNote(notes: string | undefined): boolean {
  return typeof notes === "string" && notes.startsWith(HOLIDAY_NOTE_PREFIX);
}

export function deduplicateHolidays(
  holidays: readonly AcademicHoliday[],
): AcademicHoliday[] {
  const byKey = new Map<string, AcademicHoliday>();
  for (const h of holidays) {
    if (!h || h.deletedAt) continue;
    const key = getHolidayKey(h.semesterId || "", h.date);
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, h);
      continue;
    }
    const existingTs = existing.updatedAt ?? existing.createdAt ?? "";
    const candidateTs = h.updatedAt ?? h.createdAt ?? "";
    const preferDeterministic =
      h.id === getDeterministicHolidayId(h.semesterId, h.date) &&
      existing.id !== getDeterministicHolidayId(existing.semesterId, existing.date);
    if (
      candidateTs > existingTs ||
      (candidateTs === existingTs && preferDeterministic)
    ) {
      byKey.set(key, h);
    }
  }
  return Array.from(byKey.values());
}

export function resolveTargetSemesterForDate(
  semesters: readonly Semester[],
  dateISO: ISODateString,
  profile: StudentProfile | null,
): Semester {
  const activeSemesters = semesters.filter((s) => !s.deletedAt);
  const matchingActive = activeSemesters.find(
    (s) => s.isActive && dateISO >= s.startDate && dateISO <= s.endDate,
  );
  if (matchingActive) return matchingActive;

  const matchingRange = activeSemesters.find(
    (s) => dateISO >= s.startDate && dateISO <= s.endDate,
  );
  if (matchingRange) return matchingRange;

  const active = activeSemesters.find((s) => s.isActive) ?? activeSemesters[0];
  if (active) return active;

  const now = new Date().toISOString();
  const todayISO = getTodayISODate();
  return {
    id: `sem-${Date.now().toString(36)}`,
    name: profile
      ? `${profile.semester} • ${profile.academicYear}`
      : "Current Semester",
    startDate: shiftISODate(todayISO, -45),
    endDate: shiftISODate(todayISO, 105),
    isActive: true,
    createdAt: now,
    updatedAt: now,
  };
}

export function getApplicableHolidayForDate(
  holidays: readonly AcademicHoliday[] | undefined,
  dateISO: ISODateString,
  semesterId?: string,
): AcademicHoliday | null {
  const candidates = (holidays ?? []).filter(
    (h) => !h.deletedAt && h.date === dateISO,
  );
  if (candidates.length === 0) return null;
  if (semesterId) {
    const exact = candidates.find((h) => h.semesterId === semesterId);
    if (exact) return exact;
    const legacy = candidates.find((h) => !h.semesterId);
    if (legacy) return legacy;
    return null;
  }
  return candidates[0] ?? null;
}

function slotMatchesCohort(
  slot: Pick<TimetableSlot, "division" | "batch">,
  division?: string,
  batch?: string,
): boolean {
  const filterDiv = norm(division);
  const filterBatch = norm(batch);

  if (filterDiv && filterDiv !== "ALL") {
    const slotDiv = norm(slot.division);
    if (slotDiv && slotDiv !== filterDiv) return false;
  }

  if (filterBatch && filterBatch !== "ALL") {
    const slotBatch = norm(slot.batch);
    if (slotBatch && slotBatch !== filterBatch) return false;
  }

  return true;
}

export function getScheduledSessionsForHolidayDate(params: {
  dateISO: ISODateString;
  slots: readonly TimetableSlot[];
  semesters: readonly Semester[];
  subjects: readonly Subject[];
  exceptions?: readonly TimetableException[];
  division?: string;
  batch?: string;
}): HolidayScheduledSession[] {
  const targetDate = parseISODateLocal(params.dateISO);
  const dayOfWeek = getCurrentDayOfWeek(targetDate);
  const subjectMap = new Map(
    params.subjects.filter((s) => !s.deletedAt).map((s) => [s.id, s]),
  );
  const semesterById = new Map(
    params.semesters.filter((s) => !s.deletedAt).map((s) => [s.id, s]),
  );

  const dayExceptions = (params.exceptions ?? []).filter(
    (ex) => !ex.deletedAt && ex.date === params.dateISO,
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

  const sessions: HolidayScheduledSession[] = [];

  for (const slot of params.slots) {
    if (slot.deletedAt || slot.isVerified === false) continue;
    if (slot.dayOfWeek !== dayOfWeek) continue;
    const sem = semesterById.get(slot.semesterId);
    if (sem && (params.dateISO < sem.startDate || params.dateISO > sem.endDate)) {
      continue;
    }
    if (!slotMatchesCohort(slot, params.division, params.batch)) continue;

    const ex = exceptionBySlotId.get(slot.id);
    if (ex?.type === "cancelled") continue;

    const subject = subjectMap.get(ex?.subjectId ?? slot.subjectId);
    const slotType = ex?.slotType ?? slot.slotType ?? "lecture";
    const startTime =
      ex?.type === "rescheduled" && ex.newStartTime
        ? ex.newStartTime
        : slot.startTime;
    const endTime =
      ex?.type === "rescheduled" && ex.newEndTime
        ? ex.newEndTime
        : slot.endTime;

    sessions.push({
      slotId: slot.id,
      semesterId: slot.semesterId,
      subjectId: subject?.id ?? slot.subjectId,
      subjectCode: subject?.code ?? "",
      subjectName: subject?.name ?? "Scheduled Session",
      slotType,
      startTime,
      endTime,
      isPractical: slotType === "lab",
    });
  }

  for (const extra of extraExceptions) {
    if (
      !slotMatchesCohort(
        { division: extra.division, batch: extra.batch },
        params.division,
        params.batch,
      )
    ) {
      continue;
    }
    const subject = extra.subjectId
      ? subjectMap.get(extra.subjectId)
      : undefined;
    const slotType = extra.slotType ?? "lecture";
    sessions.push({
      slotId: extra.id,
      semesterId: extra.semesterId,
      subjectId: subject?.id ?? extra.subjectId ?? extra.id,
      subjectCode: subject?.code ?? "EXTRA",
      subjectName: subject?.name ?? extra.reason ?? "Extra Class",
      slotType,
      startTime: extra.newStartTime ?? "09:00",
      endTime: extra.newEndTime ?? "10:00",
      isPractical: slotType === "lab",
    });
  }

  return sessions.sort((a, b) => a.startTime.localeCompare(b.startTime));
}

export function previewHolidayImpact(
  state: AppPersistedState,
  dateISO: ISODateString,
): HolidayImpactPreview {
  const targetSemester = resolveTargetSemesterForDate(
    state.semesters,
    dateISO,
    state.profile,
  );
  const existingHoliday = getApplicableHolidayForDate(
    state.holidays,
    dateISO,
    targetSemester.id,
  );
  const scheduledSessions = getScheduledSessionsForHolidayDate({
    dateISO,
    slots: state.slots,
    semesters: state.semesters,
    subjects: state.subjects,
    exceptions: state.exceptions,
    division: state.profile?.division,
    batch: state.profile?.batch,
  });

  const existingRecordBySlotId = new Map<string, AttendanceRecord>();
  for (const rec of state.attendanceRecords) {
    if (!rec.deletedAt && rec.date === dateISO) {
      existingRecordBySlotId.set(rec.slotId, rec);
    }
  }

  const existingMarkedSessions: HolidayImpactPreview["existingMarkedSessions"] =
    [];
  for (const s of scheduledSessions) {
    const rec = existingRecordBySlotId.get(s.slotId);
    if (rec && (rec.status === "PRESENT" || rec.status === "ABSENT")) {
      existingMarkedSessions.push({
        slotId: s.slotId,
        subjectCode: s.subjectCode,
        subjectName: s.subjectName,
        slotType: s.slotType,
        status: rec.status,
      });
    }
  }

  return {
    dateISO,
    targetSemester,
    existingHoliday,
    scheduledSessions,
    theoryCount: scheduledSessions.filter((s) => !s.isPractical).length,
    practicalCount: scheduledSessions.filter((s) => s.isPractical).length,
    existingMarkedSessions,
  };
}

export function applyHolidayToState(
  prev: AppPersistedState,
  params: {
    dateISO: ISODateString;
    title?: string;
    watermarks: Record<string, AttendanceWatermarkEntry>;
    snapshots: Record<string, HolidayAttendanceSnapshot>;
    nowISO?: ISOTimestamp;
  },
): {
  nextState: AppPersistedState;
  nextWatermarks: Record<string, AttendanceWatermarkEntry>;
  nextSnapshots: Record<string, HolidayAttendanceSnapshot>;
  holiday: AcademicHoliday;
  markedCount: number;
} {
  const nowISO = params.nowISO ?? new Date().toISOString();
  const cleanTitle = (params.title ?? "").trim() || DEFAULT_HOLIDAY_TITLE;
  const holidayNote = buildHolidayNote(cleanTitle);

  const targetSemester = resolveTargetSemesterForDate(
    prev.semesters,
    params.dateISO,
    prev.profile,
  );
  const semesters =
    prev.semesters.length > 0 ? prev.semesters : [targetSemester];

  const existingHoliday = getApplicableHolidayForDate(
    prev.holidays,
    params.dateISO,
    targetSemester.id,
  );
  const holidayId =
    existingHoliday?.id ??
    getDeterministicHolidayId(targetSemester.id, params.dateISO);
  const holidayKey = getHolidayKey(targetSemester.id, params.dateISO);

  const holiday: AcademicHoliday = {
    id: holidayId,
    semesterId: targetSemester.id,
    date: params.dateISO,
    title: cleanTitle,
    createdAt: existingHoliday?.createdAt ?? nowISO,
    updatedAt: nowISO,
    revision: (existingHoliday?.revision ?? 0) + 1,
  };

  const nextHolidays = deduplicateHolidays([
    ...prev.holidays.filter(
      (h) =>
        h.id !== holidayId &&
        !(h.date === params.dateISO && h.semesterId === targetSemester.id),
    ),
    holiday,
  ]);

  const scheduledSessions = getScheduledSessionsForHolidayDate({
    dateISO: params.dateISO,
    slots: prev.slots,
    semesters,
    subjects: prev.subjects,
    exceptions: prev.exceptions,
    division: prev.profile?.division,
    batch: prev.profile?.batch,
  });

  const nextWatermarks = { ...params.watermarks };
  const nextSnapshots = { ...params.snapshots };
  const existingSnapshot = nextSnapshots[holidayKey];
  const priorRecords: Record<string, HolidaySnapshotRecordBackup> =
    existingSnapshot ? { ...existingSnapshot.priorRecords } : {};
  const slotIdsSet = new Set<string>(existingSnapshot?.slotIdsApplied ?? []);

  const recordsByKey = new Map<string, AttendanceRecord>();
  for (const rec of prev.attendanceRecords) {
    recordsByKey.set(getAttendanceDedupKey(rec.date, rec.slotId), rec);
  }

  let markedCount = 0;

  for (const session of scheduledSessions) {
    const dedupKey = getAttendanceDedupKey(params.dateISO, session.slotId);
    const existingRec = recordsByKey.get(dedupKey);
    const wm = nextWatermarks[dedupKey];
    const detId =
      existingRec?.id ??
      wm?.id ??
      getDeterministicAttendanceId(
        params.dateISO,
        session.slotId,
        session.subjectCode,
      );

    slotIdsSet.add(session.slotId);

    // Back up any pre-holiday attendance record once before marking NO CLASS (CANCELLED)
    if (existingRec && !priorRecords[dedupKey] && !isHolidayNote(existingRec.notes)) {
      priorRecords[dedupKey] = {
        recordKey: dedupKey,
        id: detId,
        semesterId: existingRec.semesterId,
        subjectId: existingRec.subjectId,
        slotId: existingRec.slotId,
        status: existingRec.status,
        slotType: existingRec.slotType,
        startTime: existingRec.startTime,
        endTime: existingRec.endTime,
        subjectCode: existingRec.subjectCode,
        subjectName: existingRec.subjectName,
        notes: existingRec.notes,
        markedAt: existingRec.markedAt,
        createdAt: existingRec.createdAt,
        editCount: existingRec.editCount,
        revision: existingRec.revision,
        baseRevision: existingRec.baseRevision,
        lastSyncedRev: existingRec.lastSyncedRev,
      };
    }

    if (existingRec) {
      if (
        existingRec.status === "CANCELLED" &&
        existingRec.notes === holidayNote
      ) {
        continue;
      }
      const nextRevision =
        Math.max(
          existingRec.revision ?? (existingRec.editCount ?? 0) + 1,
          wm?.revision ?? 0,
        ) + 1;
      const nextEditCount = (existingRec.editCount ?? 0) + 1;
      const nextSyncedRev =
        existingRec.lastSyncedRev ?? existingRec.baseRevision ?? 0;

      recordsByKey.set(dedupKey, {
        ...existingRec,
        id: detId,
        status: "CANCELLED",
        slotType: existingRec.slotType ?? session.slotType,
        startTime: existingRec.startTime ?? session.startTime,
        endTime: existingRec.endTime ?? session.endTime,
        subjectCode: existingRec.subjectCode ?? session.subjectCode,
        subjectName: existingRec.subjectName ?? session.subjectName,
        notes: holidayNote,
        updatedAt: nowISO,
        editCount: nextEditCount,
        revision: nextRevision,
        lastSyncedRev: nextSyncedRev,
        syncStatus: "pending",
      });
      nextWatermarks[dedupKey] = {
        id: detId,
        revision: nextRevision,
        baseRevision: existingRec.baseRevision ?? 0,
        lastSyncedRev: nextSyncedRev,
        editCount: nextEditCount,
      };
      markedCount += 1;
    } else {
      const nextRev = wm ? Math.max(wm.revision, wm.lastSyncedRev, 1) + 1 : 1;
      const nextEdits = wm ? wm.editCount + 1 : 0;
      recordsByKey.set(dedupKey, {
        id: detId,
        semesterId: session.semesterId || targetSemester.id,
        subjectId: session.subjectId,
        slotId: session.slotId,
        date: params.dateISO,
        status: "CANCELLED",
        slotType: session.slotType,
        startTime: session.startTime,
        endTime: session.endTime,
        subjectCode: session.subjectCode,
        subjectName: session.subjectName,
        notes: holidayNote,
        markedAt: nowISO,
        createdAt: nowISO,
        updatedAt: nowISO,
        editCount: nextEdits,
        revision: nextRev,
        baseRevision: wm?.baseRevision ?? 0,
        lastSyncedRev: wm?.lastSyncedRev ?? 0,
        syncStatus: "pending",
      });
      nextWatermarks[dedupKey] = {
        id: detId,
        revision: nextRev,
        baseRevision: wm?.baseRevision ?? 0,
        lastSyncedRev: wm?.lastSyncedRev ?? 0,
        editCount: nextEdits,
      };
      markedCount += 1;
    }
  }

  nextSnapshots[holidayKey] = {
    holidayKey,
    holidayId,
    semesterId: targetSemester.id,
    date: params.dateISO,
    title: cleanTitle,
    savedAt: nowISO,
    priorRecords,
    slotIdsApplied: Array.from(slotIdsSet),
  };

  return {
    nextState: {
      ...prev,
      semesters,
      holidays: nextHolidays,
      attendanceRecords: Array.from(recordsByKey.values()),
    },
    nextWatermarks,
    nextSnapshots,
    holiday,
    markedCount,
  };
}

export function removeHolidayFromState(
  prev: AppPersistedState,
  params: {
    holidayId?: string;
    dateISO?: ISODateString;
    watermarks: Record<string, AttendanceWatermarkEntry>;
    snapshots: Record<string, HolidayAttendanceSnapshot>;
    nowISO?: ISOTimestamp;
  },
): {
  nextState: AppPersistedState;
  nextWatermarks: Record<string, AttendanceWatermarkEntry>;
  nextSnapshots: Record<string, HolidayAttendanceSnapshot>;
  removedHoliday: AcademicHoliday | null;
  restoredCount: number;
} {
  const nowISO = params.nowISO ?? new Date().toISOString();
  const targetHoliday =
    prev.holidays.find(
      (h) =>
        !h.deletedAt &&
        ((params.holidayId && h.id === params.holidayId) ||
          (params.dateISO && h.date === params.dateISO)),
    ) ?? null;

  const targetDate = targetHoliday?.date ?? params.dateISO;
  if (!targetDate) {
    return {
      nextState: prev,
      nextWatermarks: params.watermarks,
      nextSnapshots: params.snapshots,
      removedHoliday: null,
      restoredCount: 0,
    };
  }

  const targetSemesterId =
    targetHoliday?.semesterId ??
    resolveTargetSemesterForDate(prev.semesters, targetDate, prev.profile).id;
  const holidayKey = getHolidayKey(targetSemesterId, targetDate);

  const nextHolidays = prev.holidays.filter((h) => {
    if (targetHoliday && h.id === targetHoliday.id) return false;
    if (params.holidayId && h.id === params.holidayId) return false;
    if (h.date === targetDate && h.semesterId === targetSemesterId) return false;
    return true;
  });

  const nextWatermarks = { ...params.watermarks };
  const nextSnapshots = { ...params.snapshots };
  const snapshot =
    nextSnapshots[holidayKey] ??
    Object.values(nextSnapshots).find(
      (s) =>
        (targetHoliday && s.holidayId === targetHoliday.id) ||
        s.date === targetDate,
    );

  const nextRecords: AttendanceRecord[] = [];
  let restoredCount = 0;

  for (const rec of prev.attendanceRecords) {
    if (rec.date !== targetDate) {
      nextRecords.push(rec);
      continue;
    }

    const dedupKey = getAttendanceDedupKey(rec.date, rec.slotId);
    const prior = snapshot?.priorRecords[dedupKey];
    const inHolidayScope =
      Boolean(prior) ||
      Boolean(snapshot?.slotIdsApplied.includes(rec.slotId)) ||
      isHolidayNote(rec.notes);

    if (!inHolidayScope || rec.status !== "CANCELLED") {
      // Preserve any manual attendance records (e.g. Present/Absent marked independently).
      nextRecords.push(rec);
      continue;
    }

    const wm = nextWatermarks[dedupKey];
    if (prior && prior.status !== "NOT_MARKED") {
      const nextRev =
        Math.max(rec.revision ?? 1, wm?.revision ?? 0, prior.revision ?? 0) + 1;
      const nextEdits = (rec.editCount ?? 0) + 1;
      const syncedRev = rec.lastSyncedRev ?? rec.baseRevision ?? 0;
      nextRecords.push({
        ...rec,
        status: prior.status,
        notes: prior.notes,
        markedAt: prior.markedAt,
        updatedAt: nowISO,
        editCount: nextEdits,
        revision: nextRev,
        lastSyncedRev: syncedRev,
        syncStatus: "pending",
      });
      nextWatermarks[dedupKey] = {
        id: rec.id,
        revision: nextRev,
        baseRevision: rec.baseRevision ?? prior.baseRevision ?? 0,
        lastSyncedRev: syncedRev,
        editCount: nextEdits,
      };
      restoredCount += 1;
    } else {
      // Revert to NOT_MARKED via soft-delete watermark so Firestore cleans up cleanly.
      const nextRev = Math.max(rec.revision ?? 1, wm?.revision ?? 0) + 1;
      const nextEdits = (rec.editCount ?? wm?.editCount ?? 0) + 1;
      nextWatermarks[dedupKey] = {
        id: rec.id,
        revision: nextRev,
        baseRevision: rec.baseRevision ?? wm?.baseRevision ?? 0,
        lastSyncedRev: rec.lastSyncedRev ?? rec.baseRevision ?? wm?.lastSyncedRev ?? 0,
        editCount: nextEdits,
        deletedAt: nowISO,
      };
      restoredCount += 1;
    }
  }

  delete nextSnapshots[holidayKey];
  if (snapshot && snapshot.holidayKey !== holidayKey) {
    delete nextSnapshots[snapshot.holidayKey];
  }

  return {
    nextState: {
      ...prev,
      holidays: nextHolidays,
      attendanceRecords: nextRecords,
    },
    nextWatermarks,
    nextSnapshots,
    removedHoliday: targetHoliday,
    restoredCount,
  };
}

export function editHolidayInState(
  prev: AppPersistedState,
  params: {
    holidayId: string;
    newDateISO?: ISODateString;
    newTitle: string;
    watermarks: Record<string, AttendanceWatermarkEntry>;
    snapshots: Record<string, HolidayAttendanceSnapshot>;
    nowISO?: ISOTimestamp;
  },
): {
  nextState: AppPersistedState;
  nextWatermarks: Record<string, AttendanceWatermarkEntry>;
  nextSnapshots: Record<string, HolidayAttendanceSnapshot>;
} {
  const nowISO = params.nowISO ?? new Date().toISOString();
  const existing = prev.holidays.find(
    (h) => !h.deletedAt && h.id === params.holidayId,
  );
  if (!existing) {
    return {
      nextState: prev,
      nextWatermarks: params.watermarks,
      nextSnapshots: params.snapshots,
    };
  }

  const targetDate = params.newDateISO?.trim() || existing.date;
  const cleanTitle = params.newTitle.trim() || DEFAULT_HOLIDAY_TITLE;

  if (targetDate !== existing.date) {
    const removed = removeHolidayFromState(prev, {
      holidayId: existing.id,
      dateISO: existing.date,
      watermarks: params.watermarks,
      snapshots: params.snapshots,
      nowISO,
    });
    const applied = applyHolidayToState(removed.nextState, {
      dateISO: targetDate,
      title: cleanTitle,
      watermarks: removed.nextWatermarks,
      snapshots: removed.nextSnapshots,
      nowISO,
    });
    return {
      nextState: applied.nextState,
      nextWatermarks: applied.nextWatermarks,
      nextSnapshots: applied.nextSnapshots,
    };
  }

  const applied = applyHolidayToState(prev, {
    dateISO: existing.date,
    title: cleanTitle,
    watermarks: params.watermarks,
    snapshots: params.snapshots,
    nowISO,
  });
  return {
    nextState: applied.nextState,
    nextWatermarks: applied.nextWatermarks,
    nextSnapshots: applied.nextSnapshots,
  };
}

/**
 * Ensures any active holiday (e.g. from before this update or synced from another device)
 * automatically marks all matching scheduled theory & practical/lab slots as NO CLASS (CANCELLED).
 */
export function reconcileExistingHolidaysToState(
  prev: AppPersistedState,
  params: {
    watermarks: Record<string, AttendanceWatermarkEntry>;
    snapshots: Record<string, HolidayAttendanceSnapshot>;
    nowISO?: ISOTimestamp;
  },
): {
  changed: boolean;
  nextState: AppPersistedState;
  nextWatermarks: Record<string, AttendanceWatermarkEntry>;
  nextSnapshots: Record<string, HolidayAttendanceSnapshot>;
} {
  const activeHolidays = deduplicateHolidays(prev.holidays);
  if (activeHolidays.length === 0 || prev.slots.length === 0) {
    return {
      changed: false,
      nextState: prev,
      nextWatermarks: params.watermarks,
      nextSnapshots: params.snapshots,
    };
  }

  let current = prev;
  let watermarks = params.watermarks;
  let snapshots = params.snapshots;
  let changed = false;

  for (const hol of activeHolidays) {
    const targetSem = resolveTargetSemesterForDate(
      current.semesters,
      hol.date,
      current.profile,
    );
    if (hol.semesterId && hol.semesterId !== targetSem.id) continue;

    const scheduled = getScheduledSessionsForHolidayDate({
      dateISO: hol.date,
      slots: current.slots,
      semesters: current.semesters,
      subjects: current.subjects,
      exceptions: current.exceptions,
      division: current.profile?.division,
      batch: current.profile?.batch,
    });
    if (scheduled.length === 0) continue;

    const existingRecords = new Map<string, AttendanceRecord>();
    for (const r of current.attendanceRecords) {
      if (!r.deletedAt && r.date === hol.date) {
        existingRecords.set(r.slotId, r);
      }
    }

    const needsApply = scheduled.some((s) => {
      const rec = existingRecords.get(s.slotId);
      return !rec || rec.status !== "CANCELLED";
    });

    if (needsApply) {
      const applied = applyHolidayToState(current, {
        dateISO: hol.date,
        title: hol.title,
        watermarks,
        snapshots,
        nowISO: params.nowISO,
      });
      current = applied.nextState;
      watermarks = applied.nextWatermarks;
      snapshots = applied.nextSnapshots;
      changed = true;
    }
  }

  return {
    changed,
    nextState: current,
    nextWatermarks: watermarks,
    nextSnapshots: snapshots,
  };
}
