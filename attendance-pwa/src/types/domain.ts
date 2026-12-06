export type ISODateString = string; // YYYY-MM-DD
export type Time24HourString = string; // HH:mm
export type ISOTimestamp = string; // ISO-8601 UTC timestamp

export type DayOfWeek = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0 = Sunday ... 6 = Saturday

export type AttendanceStatus = 'PRESENT' | 'ABSENT' | 'CANCELLED' | 'NOT_MARKED';

export type AIImportStatus = 'pending' | 'parsed' | 'verified' | 'applied' | 'failed';

export interface StudentProfileInput {
  studentName?: string;
  collegeName: string;
  department: string;
  semester: string;
  division: string;
  batch: string;
  academicYear: string;
  defaultTargetPercentage?: number;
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
}

export interface Semester {
  id: string;
  name: string;
  startDate: ISODateString;
  endDate: ISODateString;
  isActive: boolean;
  createdAt: ISOTimestamp;
  updatedAt: ISOTimestamp;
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
  slotType?: 'lecture' | 'lab' | 'tutorial';
  isVerified?: boolean;
  sourceDraftId?: string;
  createdAt: ISOTimestamp;
  updatedAt: ISOTimestamp;
}

export interface AttendanceRecord {
  id: string;
  semesterId: string;
  subjectId: string;
  slotId: string;
  date: ISODateString;
  status: AttendanceStatus;
  slotType?: 'lecture' | 'lab' | 'tutorial';
  startTime?: Time24HourString;
  endTime?: Time24HourString;
  subjectCode?: string;
  subjectName?: string;
  notes?: string;
  markedAt: ISOTimestamp;
  updatedAt: ISOTimestamp;
  editCount?: number;
}

export interface AcademicHoliday {
  id: string;
  semesterId: string;
  date: ISODateString;
  title: string;
  createdAt: ISOTimestamp;
}

export type TimetableExceptionType = 'cancelled' | 'rescheduled' | 'extra';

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
  slotType?: 'lecture' | 'lab' | 'tutorial';
  division?: string;
  batch?: string;
  reason?: string;
  createdAt: ISOTimestamp;
  updatedAt: ISOTimestamp;
}

export interface AIImportJob {
  id: string;
  sourceType: 'image' | 'pdf' | 'text';
  fileName?: string;
  rawInputPreview: string;
  status: AIImportStatus;
  extractionResultJson?: string;
  errorMessage?: string;
  createdAt: ISOTimestamp;
  updatedAt: ISOTimestamp;
}

export interface DatabaseHealthSummary {
  isReady: boolean;
  databaseName: string;
  schemaVersion: number;
  counts: {
    profiles: number;
    semesters: number;
    subjects: number;
    timetableSlots: number;
    attendanceRecords: number;
    holidays: number;
    timetableExceptions: number;
    aiImportJobs: number;
  };
}
