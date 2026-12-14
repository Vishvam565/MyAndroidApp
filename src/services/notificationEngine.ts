import type {
  AppNotification,
  AttendanceRecord,
  AttendanceStatus,
  ISODateString,
  NotificationCategory,
  NotificationPreferences,
  NotificationPriority,
} from "@/types/domain";
import type { OverallAttendanceReport } from "@/utils/attendanceCalculationEngine";
import type { DailyScheduleSummary } from "@/utils/scheduleEngine";

export const MAX_NOTIFICATIONS = 120;

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  attendanceReminders: true,
  timetableReminders: true,
  practicalReminders: true,
  attendanceWarnings: true,
  syncNotifications: true,
  appAnnouncements: true,
};

export type NotificationFilterCategory = "all" | NotificationCategory;

export interface NotificationCategoryMeta {
  key: NotificationCategory;
  label: string;
  icon: string;
}

export const NOTIFICATION_CATEGORIES: readonly NotificationCategoryMeta[] = [
  { key: "attendance", label: "Attendance", icon: "checkmark-circle-outline" },
  { key: "timetable", label: "Timetable", icon: "calendar-outline" },
  { key: "practical", label: "Practical/Lab", icon: "flask-outline" },
  { key: "reminders", label: "Reminders", icon: "alarm-outline" },
  { key: "sync", label: "Data Synchronization", icon: "cloud-done-outline" },
  { key: "security", label: "Account and Security", icon: "shield-checkmark-outline" },
  { key: "updates", label: "App Updates", icon: "sparkles-outline" },
  { key: "system", label: "System Messages", icon: "information-circle-outline" },
] as const;

export function getNotificationCategoryLabel(category: NotificationCategory): string {
  return (
    NOTIFICATION_CATEGORIES.find((entry) => entry.key === category)?.label ??
    "System Messages"
  );
}

export function getNotificationCategoryIcon(category: NotificationCategory): string {
  return (
    NOTIFICATION_CATEGORIES.find((entry) => entry.key === category)?.icon ??
    "notifications-outline"
  );
}

export interface CreateNotificationInput {
  id: string;
  userId: string;
  title: string;
  message: string;
  category: NotificationCategory;
  timestamp?: string;
  actionRoute?: string;
  relatedSubjectId?: string;
  relatedDate?: ISODateString;
  priority?: NotificationPriority;
  reNotifyIfChanged?: boolean;
  isWarning?: boolean;
}

export function isNotificationAllowedByPreferences(
  input: Pick<CreateNotificationInput, "category" | "priority" | "isWarning">,
  prefs: NotificationPreferences,
): boolean {
  switch (input.category) {
    case "attendance":
      if (input.isWarning || input.priority === "high") {
        return prefs.attendanceWarnings;
      }
      return prefs.attendanceReminders;
    case "timetable":
      return prefs.timetableReminders;
    case "practical":
      return prefs.practicalReminders;
    case "reminders":
      return prefs.attendanceReminders || prefs.timetableReminders;
    case "sync":
      return prefs.syncNotifications;
    case "updates":
    case "system":
      return prefs.appAnnouncements;
    case "security":
      return true;
    default:
      return true;
  }
}

export function sortNotificationsNewestFirst(
  items: readonly AppNotification[],
): AppNotification[] {
  return [...items].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}

export function countUnreadNotifications(
  items: readonly AppNotification[],
): number {
  let count = 0;
  for (const item of items) {
    if (!item.isRead) count += 1;
  }
  return count;
}

export function filterNotificationsByCategory(
  items: readonly AppNotification[],
  category: NotificationFilterCategory,
): AppNotification[] {
  const sorted = sortNotificationsNewestFirst(items);
  if (category === "all") return sorted;
  return sorted.filter((item) => item.category === category);
}

export function upsertNotification(
  existing: readonly AppNotification[],
  input: CreateNotificationInput,
  prefs: NotificationPreferences,
): { next: AppNotification[]; changed: boolean } {
  if (!isNotificationAllowedByPreferences(input, prefs)) {
    return { next: [...existing], changed: false };
  }

  const now = input.timestamp ?? new Date().toISOString();
  const nextEntry: AppNotification = {
    id: input.id,
    userId: input.userId,
    title: input.title.trim(),
    message: input.message.trim(),
    category: input.category,
    timestamp: now,
    isRead: false,
    actionRoute: input.actionRoute,
    relatedSubjectId: input.relatedSubjectId,
    relatedDate: input.relatedDate,
    priority: input.priority ?? "normal",
  };

  const existingIdx = existing.findIndex((item) => item.id === input.id);
  if (existingIdx >= 0) {
    const prev = existing[existingIdx]!;
    if (prev.title === nextEntry.title && prev.message === nextEntry.message) {
      return { next: [...existing], changed: false };
    }
    if (!input.reNotifyIfChanged) {
      return { next: [...existing], changed: false };
    }
    const updated = [...existing];
    updated[existingIdx] = {
      ...prev,
      ...nextEntry,
      isRead: false,
    };
    return {
      next: sortNotificationsNewestFirst(updated).slice(0, MAX_NOTIFICATIONS),
      changed: true,
    };
  }

  return {
    next: sortNotificationsNewestFirst([nextEntry, ...existing]).slice(
      0,
      MAX_NOTIFICATIONS,
    ),
    changed: true,
  };
}

export function markNotificationRead(
  existing: readonly AppNotification[],
  id: string,
): { next: AppNotification[]; changed: boolean } {
  let changed = false;
  const next = existing.map((item) => {
    if (item.id === id && !item.isRead) {
      changed = true;
      return { ...item, isRead: true };
    }
    return item;
  });
  return { next, changed };
}

export function markAllNotificationsRead(
  existing: readonly AppNotification[],
): { next: AppNotification[]; changed: boolean } {
  let changed = false;
  const next = existing.map((item) => {
    if (!item.isRead) {
      changed = true;
      return { ...item, isRead: true };
    }
    return item;
  });
  return { next, changed };
}

export function deleteNotificationById(
  existing: readonly AppNotification[],
  id: string,
): { next: AppNotification[]; changed: boolean } {
  const next = existing.filter((item) => item.id !== id);
  return { next, changed: next.length !== existing.length };
}

export function clearAllNotifications(): AppNotification[] {
  return [];
}

const KNOWN_STATIC_ROUTES = new Set<string>([
  "/",
  "/(tabs)",
  "/(tabs)/index",
  "/(tabs)/attendance",
  "/(tabs)/timetable",
  "/(tabs)/reports",
  "/(tabs)/profile",
  "/timetable-import",
  "/auth",
  "/auth?from=profile",
  "/notifications",
]);

export function resolveSafeNotificationRoute(actionRoute?: string): string {
  if (!actionRoute) return "/(tabs)";
  const trimmed = actionRoute.trim();
  if (KNOWN_STATIC_ROUTES.has(trimmed)) return trimmed;
  if (/^\/subject\/[A-Za-z0-9_-]+$/.test(trimmed)) return trimmed;
  return "/(tabs)";
}

export function evaluateGenuineNotifications(params: {
  existing: readonly AppNotification[];
  userId: string;
  todayISO: ISODateString;
  todaySchedule: DailyScheduleSummary;
  overallReport: OverallAttendanceReport;
  attendanceRecords: readonly AttendanceRecord[];
  prefs: NotificationPreferences;
  nowISO?: string;
}): { next: AppNotification[]; changed: boolean } {
  let current = [...params.existing];
  let anyChanged = false;
  const nowISO = params.nowISO ?? new Date().toISOString();

  const apply = (input: CreateNotificationInput) => {
    const res = upsertNotification(current, input, params.prefs);
    if (res.changed) {
      current = res.next;
      anyChanged = true;
    }
  };

  const todayRecordMap = new Map<string, AttendanceStatus>();
  for (const rec of params.attendanceRecords) {
    if (!rec.deletedAt && rec.date === params.todayISO) {
      todayRecordMap.set(rec.slotId, rec.status);
    }
  }

  // 1. Today's active schedule summary (theory + practical) when timetable exists.
  const activeClasses = params.todaySchedule.classes.filter(
    (c) => c.status !== "cancelled",
  );
  if (activeClasses.length > 0 && !params.todaySchedule.holiday) {
    const theoryCount = activeClasses.filter((c) => !c.isPractical).length;
    const labCount = activeClasses.filter((c) => c.isPractical).length;
    const parts: string[] = [];
    if (theoryCount > 0) parts.push(`${theoryCount} theory`);
    if (labCount > 0) parts.push(`${labCount} practical/lab`);
    apply({
      id: `tt-today-${params.todayISO}`,
      userId: params.userId,
      title: `Today's Schedule Ready (${params.todaySchedule.dayLabel})`,
      message: `${activeClasses.length} scheduled class${activeClasses.length === 1 ? "" : "es"} today (${parts.join(", ")}).`,
      category: "timetable",
      timestamp: nowISO,
      actionRoute: "/(tabs)/attendance",
      relatedDate: params.todayISO,
      priority: "low",
    });
  }

  // 2. Upcoming class within 15 minutes & unmarked ended classes.
  for (const cls of activeClasses) {
    const slotKey = cls.slotId ?? cls.id;
    const recStatus = todayRecordMap.get(slotKey) ?? "NOT_MARKED";

    if (
      cls.status === "upcoming" &&
      cls.minutesUntilStart !== undefined &&
      cls.minutesUntilStart <= 15
    ) {
      apply({
        id: `upcoming-${params.todayISO}-${slotKey}`,
        userId: params.userId,
        title: cls.isPractical
          ? `Practical Starts Soon: ${cls.subjectCode || cls.subjectName}`
          : `Upcoming Class: ${cls.subjectCode || cls.subjectName}`,
        message: `${cls.subjectName} starts in ${cls.minutesUntilStart} min (${cls.startTime}–${cls.endTime})${cls.room ? ` • ${cls.room}` : ""}.`,
        category: cls.isPractical ? "practical" : "reminders",
        timestamp: nowISO,
        actionRoute: "/(tabs)/attendance",
        relatedSubjectId: cls.subjectId,
        relatedDate: params.todayISO,
        priority: "normal",
      });
    }

    if (cls.status === "completed" && recStatus === "NOT_MARKED") {
      apply({
        id: `unmarked-${params.todayISO}-${slotKey}`,
        userId: params.userId,
        title: cls.isPractical
          ? `Unmarked Practical: ${cls.subjectCode || cls.subjectName}`
          : `Unmarked Attendance: ${cls.subjectCode || cls.subjectName}`,
        message: `${cls.subjectName} (${cls.startTime}–${cls.endTime}) has ended and is not marked yet.`,
        category: cls.isPractical ? "practical" : "attendance",
        timestamp: nowISO,
        actionRoute: "/(tabs)/attendance",
        relatedSubjectId: cls.subjectId,
        relatedDate: params.todayISO,
        priority: "normal",
      });
    }
  }

  // 3. Subject below target warnings and target-achieved recoveries.
  for (const sub of params.overallReport.subjects) {
    if (!sub.overall.hasEligibleSessions) continue;
    const warnId = `low-att-${sub.subjectId}`;
    const hadLowWarning = current.some((n) => n.id === warnId);

    if (!sub.overall.isOnTrack) {
      apply({
        id: warnId,
        userId: params.userId,
        title: `Below Target: ${sub.subjectCode}`,
        message: `${sub.subjectName} is at ${sub.overall.percentage.toFixed(1)}% (target ${sub.targetPercentage}%). Attend next ${sub.overall.classesNeededToRecover} class${sub.overall.classesNeededToRecover === 1 ? "" : "es"} to recover.`,
        category: "attendance",
        timestamp: nowISO,
        actionRoute: `/subject/${sub.subjectId}`,
        relatedSubjectId: sub.subjectId,
        priority: "high",
        isWarning: true,
        reNotifyIfChanged: false,
      });
    } else if (hadLowWarning) {
      apply({
        id: `target-hit-${sub.subjectId}-${params.todayISO}`,
        userId: params.userId,
        title: `Target Reached: ${sub.subjectCode}`,
        message: `${sub.subjectName} recovered to ${sub.overall.percentage.toFixed(1)}% (>= ${sub.targetPercentage}%).`,
        category: "attendance",
        timestamp: nowISO,
        actionRoute: `/subject/${sub.subjectId}`,
        relatedSubjectId: sub.subjectId,
        relatedDate: params.todayISO,
        priority: "normal",
      });
    }
  }

  return { next: current, changed: anyChanged };
}
