import { DEFAULT_ATTENDANCE_TARGET } from "@/constants/app";
import {
  clearOwnerLocalData,
  EMPTY_APP_STATE,
  LOCAL_OWNER_UID,
  loadLocalState,
  saveLocalState,
} from "@/services/localDb";
import { deduplicateAttendanceRecords } from "@/services/syncEngine";
import type {
  AppPersistedState,
  AttendanceBackupPayload,
} from "@/types/domain";
import type { OverallAttendanceReport } from "@/utils/attendanceCalculationEngine";
import { normalizeThemePreference } from "@/utils/themePreference";

export const DEFAULT_APP_STATE: AppPersistedState = EMPTY_APP_STATE;

export async function loadAppState(
  ownerUid: string = LOCAL_OWNER_UID,
): Promise<AppPersistedState> {
  return loadLocalState(ownerUid);
}

export async function saveAppState(
  state: AppPersistedState,
  prevState: AppPersistedState = EMPTY_APP_STATE,
  ownerUid: string = LOCAL_OWNER_UID,
): Promise<void> {
  await saveLocalState(ownerUid, prevState, state);
}

export async function clearPersistedAppState(
  ownerUid: string = LOCAL_OWNER_UID,
): Promise<void> {
  await clearOwnerLocalData(ownerUid);
}

export function buildBackupPayload(
  state: AppPersistedState,
): AttendanceBackupPayload {
  return {
    format: "attendanceos-backup",
    backupSchemaVersion: 1,
    createdAt: new Date().toISOString(),
    data: {
      profile: state.profile,
      semesters: state.semesters,
      subjects: state.subjects,
      slots: state.slots,
      attendanceRecords: state.attendanceRecords,
      holidays: state.holidays,
      exceptions: state.exceptions,
    },
    settings: {
      ...state.settings,
      defaultTargetPercentage:
        state.profile?.defaultTargetPercentage ?? DEFAULT_ATTENDANCE_TARGET,
    },
  };
}

export function parseBackupJson(rawText: string): {
  isValid: boolean;
  error?: string;
  state?: AppPersistedState;
} {
  try {
    const parsed = JSON.parse(rawText) as Partial<AttendanceBackupPayload> & {
      data?: Record<string, unknown>;
    };

    if (!parsed || parsed.format !== "attendanceos-backup" || !parsed.data) {
      return { isValid: false, error: "Invalid AttendanceOS backup format." };
    }

    const d = parsed.data as Partial<AppPersistedState> & {
      studentProfile?: AppPersistedState["profile"];
      timetableSessions?: AppPersistedState["slots"];
      timetableExceptions?: AppPersistedState["exceptions"];
    };

    const rawProfile = d.profile ?? d.studentProfile ?? null;
    if (
      rawProfile !== null &&
      (typeof rawProfile !== "object" ||
        typeof rawProfile.collegeName !== "string" ||
        typeof rawProfile.department !== "string")
    ) {
      return {
        isValid: false,
        error: "Backup contains invalid student profile data.",
      };
    }
    const profile = rawProfile;
    const slots = Array.isArray(d.slots)
      ? d.slots
      : Array.isArray(d.timetableSessions)
        ? d.timetableSessions
        : [];
    const exceptions = Array.isArray(d.exceptions)
      ? d.exceptions
      : Array.isArray(d.timetableExceptions)
        ? d.timetableExceptions
        : [];

    return {
      isValid: true,
      state: {
        version: 1,
        profile,
        semesters: Array.isArray(d.semesters) ? d.semesters : [],
        subjects: Array.isArray(d.subjects) ? d.subjects : [],
        slots,
        attendanceRecords: deduplicateAttendanceRecords(
          Array.isArray(d.attendanceRecords) ? d.attendanceRecords : [],
        ),
        holidays: Array.isArray(d.holidays) ? d.holidays : [],
        exceptions,
        settings: {
          theme: normalizeThemePreference(parsed.settings?.theme),
          splitTheoryPractical: parsed.settings?.splitTheoryPractical ?? true,
          lowAttendanceAlerts: parsed.settings?.lowAttendanceAlerts ?? true,
        },
      },
    };
  } catch {
    return {
      isValid: false,
      error: "Could not parse JSON backup. Check pasted text.",
    };
  }
}

export function formatReportAsShareText(
  report: OverallAttendanceReport,
  studentName?: string,
): string {
  const header = `AttendanceOS Report${studentName ? ` — ${studentName}` : ""}`;
  const overallLine = `Overall: ${report.overall.percentage.toFixed(1)}% (${report.overall.presentCount}/${report.overall.totalEligibleSessions} present)`;
  const subjectLines = report.subjects.map((sub) => {
    const statusText = sub.overall.isOnTrack
      ? `Safe (${sub.overall.safeBunks} bunks left)`
      : `Recover (${sub.overall.classesNeededToRecover} needed)`;
    return `• ${sub.subjectCode} ${sub.subjectName}: ${sub.overall.percentage.toFixed(1)}% (${sub.overall.presentCount}/${sub.overall.totalEligibleSessions}) — ${statusText}`;
  });

  return [header, overallLine, "", ...subjectLines].join("\n");
}
