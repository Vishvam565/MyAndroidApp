import type { ThemePreference } from "../utils/themePreference";

export type ISODateString = string; // YYYY-MM-DD
export type Time24HourString = string; // HH:mm
export type ISOTimestamp = string; // ISO-8601 UTC timestamp

export type DayOfWeek = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0 = Sunday ... 6 = Saturday

export type AttendanceStatus =
  "PRESENT" | "ABSENT" | "CANCELLED" | "NOT_MARKED";

export type SlotType = "lecture" | "lab" | "tutorial" | "activity";

export type DetectedSessionType =
  "theory" | "practical" | "tutorial" | "activity" | "unknown";

export type TimetableCommitMode = "append" | "replace" | "revision";

export interface StudentProfileInput {
  studentName?: string;
  collegeName: string;
  department: string;
  semester: string;
  division: string;
  batch: string;
  academicYear: string;
  defaultTargetPercentage?: number;
  semesterStartDate?: ISODateString;
}

export interface StudentProfile {
  id: string;
  studentName?: string;
  collegeName: string;
  department: string;
  semester: string;
  division: string;
  batch: string;
  academicYear: string;
  defaultTargetPercentage: number;
  onboardingCompleted: boolean;
  createdAt: ISOTimestamp;
  updatedAt: ISOTimestamp;
  revision?: number;
}

export interface Semester {
  id: string;
  name: string;
  startDate: ISODateString;
  endDate: ISODateString;
  isActive: boolean;
  createdAt: ISOTimestamp;
  updatedAt: ISOTimestamp;
  revision?: number;
  deletedAt?: ISOTimestamp;
}

export interface Subject {
  id: string;
  semesterId: string;
  code: string;
  name: string;
  color: string;
  credits?: number;
  targetPercentage?: number;
  instructor?: string;
  createdAt: ISOTimestamp;
  updatedAt: ISOTimestamp;
  revision?: number;
  deletedAt?: ISOTimestamp;
}

export interface TimetableSlot {
  id: string;
  semesterId: string;
  subjectId: string;
  dayOfWeek: DayOfWeek;
  startTime: Time24HourString;
  endTime: Time24HourString;
  room?: string;
  faculty?: string;
  division?: string;
  batch?: string;
  slotType?: SlotType;
  isVerified?: boolean;
  effectiveFrom?: ISODateString;
  effectiveTo?: ISODateString;
  timetableVersion?: number;
  createdAt: ISOTimestamp;
  updatedAt: ISOTimestamp;
  revision?: number;
  deletedAt?: ISOTimestamp;
}

export interface AttendanceRecord {
  id: string;
  semesterId: string;
  subjectId: string;
  slotId: string;
  date: ISODateString;
  status: AttendanceStatus;
  slotType?: SlotType;
  startTime?: Time24HourString;
  endTime?: Time24HourString;
  subjectCode?: string;
  subjectName?: string;
  notes?: string;
  markedAt: ISOTimestamp;
  createdAt?: ISOTimestamp;
  updatedAt: ISOTimestamp;
  serverUpdatedAt?: ISOTimestamp;
  editCount?: number;
  revision?: number;
  baseRevision?: number;
  lastSyncedRev?: number;
  deviceId?: string;
  syncStatus?: "pending" | "synced" | "conflict" | "error";
  deletedAt?: ISOTimestamp;
}

export interface AcademicHoliday {
  id: string;
  semesterId: string;
  date: ISODateString;
  title: string;
  createdAt: ISOTimestamp;
  updatedAt?: ISOTimestamp;
  revision?: number;
  deletedAt?: ISOTimestamp;
}

export type TimetableExceptionType = "cancelled" | "rescheduled" | "extra";

export interface TimetableException {
  id: string;
  semesterId: string;
  date: ISODateString;
  slotId?: string;
  subjectId?: string;
  type: TimetableExceptionType;
  newStartTime?: Time24HourString;
  newEndTime?: Time24HourString;
  newRoom?: string;
  newFaculty?: string;
  slotType?: SlotType;
  division?: string;
  batch?: string;
  reason?: string;
  createdAt: ISOTimestamp;
  updatedAt: ISOTimestamp;
  revision?: number;
  deletedAt?: ISOTimestamp;
}

export interface ParsedTimetableRecord {
  id: string;
  dayOfWeek: DayOfWeek | null;
  dayLabel?: string;
  startTime: string | null;
  endTime: string | null;
  subjectCode: string | null;
  subjectName: string | null;
  sessionType: DetectedSessionType;
  division: string | null;
  batch: string | null;
  room: string | null;
  faculty?: string | null;
  rawText: string;
  confidence: number;
  warnings: string[];
  needsReview: boolean;
  source?: "ai" | "manual";
}

export type { ThemePreference } from "../utils/themePreference";

export interface AppSettings {
  theme: ThemePreference;
  splitTheoryPractical: boolean;
  lowAttendanceAlerts: boolean;
  updatedAt?: ISOTimestamp;
  revision?: number;
}

export interface AppPersistedState {
  version: number;
  profile: StudentProfile | null;
  semesters: Semester[];
  subjects: Subject[];
  slots: TimetableSlot[];
  attendanceRecords: AttendanceRecord[];
  holidays: AcademicHoliday[];
  exceptions: TimetableException[];
  settings: AppSettings;
}

export type SyncCollectionName =
  | "profile"
  | "settings"
  | "semesters"
  | "subjects"
  | "timetableSlots"
  | "attendanceRecords"
  | "holidays"
  | "exceptions";

export type SyncOperationKind = "upsert" | "delete";

export type OutboxItemStatus = "pending" | "in_flight" | "failed_permanent";

export interface SyncOutboxItem {
  opId: string;
  ownerUid: string;
  collection: SyncCollectionName;
  docId: string;
  operation: SyncOperationKind;
  payloadJson: string | null;
  clientUpdatedAt: ISOTimestamp;
  revision: number;
  status: OutboxItemStatus;
  attempts: number;
  nextRetryAt?: ISOTimestamp | null;
  lastError?: string | null;
  createdAt: ISOTimestamp;
}

export interface RecordConflictItem {
  recordKey: string;
  date: ISODateString;
  slotId: string;
  subjectId: string;
  semesterId?: string;
  subjectCode?: string;
  subjectName?: string;
  localRecord: AttendanceRecord;
  remoteRecord: AttendanceRecord;
  detectedAt: ISOTimestamp;
}

export interface ConflictResolutionBackup {
  id: string;
  recordKey: string;
  chosenSide: 'local' | 'remote';
  localRecord: AttendanceRecord;
  remoteRecord: AttendanceRecord;
  resolvedRecord: AttendanceRecord;
  resolvedAt: ISOTimestamp;
  verifiedInCloud: boolean;
}

export type SyncStatusState =
  "local-only" | "synced" | "syncing" | "offline" | "auth-required" | "error";

export interface SyncStatusSnapshot {
  status: SyncStatusState;
  userId: string | null;
  userEmail: string | null;
  isOnline: boolean;
  pendingCount: number;
  failedPermanentCount: number;
  unresolvedConflictsCount: number;
  lastSyncedAt: ISOTimestamp | null;
  nextAutoSyncAt?: ISOTimestamp | null;
  conflictsResolved: number;
  lastError: string | null;
}

export interface AttendanceBackupPayload {
  format: "attendanceos-backup";
  backupSchemaVersion: number;
  createdAt: ISOTimestamp;
  data: Omit<AppPersistedState, "version" | "settings">;
  settings: AppSettings & { defaultTargetPercentage: number };
}

export type NotificationCategory =
  | "attendance"
  | "timetable"
  | "practical"
  | "reminders"
  | "sync"
  | "security"
  | "updates"
  | "system";

export type NotificationPriority = "low" | "normal" | "high";

export interface AppNotification {
  id: string;
  userId: string;
  title: string;
  message: string;
  category: NotificationCategory;
  timestamp: ISOTimestamp;
  isRead: boolean;
  actionRoute?: string;
  relatedSubjectId?: string;
  relatedDate?: ISODateString;
  priority: NotificationPriority;
}

export interface NotificationPreferences {
  attendanceReminders: boolean;
  timetableReminders: boolean;
  practicalReminders: boolean;
  attendanceWarnings: boolean;
  syncNotifications: boolean;
  appAnnouncements: boolean;
}
