export type ISODateString = string; // YYYY-MM-DD
export type Time24HourString = string; // HH:mm
export type ISOTimestamp = string; // ISO-8601 UTC timestamp

export type DayOfWeek = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0 = Sunday ... 6 = Saturday

export type AttendanceStatus = 'present' | 'absent' | 'cancelled' | 'excused';

export type AIImportStatus = 'pending' | 'parsed' | 'applied' | 'failed';

export interface StudentProfile {
  id: string;
  fullName: string;
  institution?: string;
  program?: string;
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
  slotType?: 'lecture' | 'lab' | 'tutorial';
  createdAt: ISOTimestamp;
  updatedAt: ISOTimestamp;
}

export interface AttendanceRecord {
  id: string;
  semesterId: string;
  subjectId: string;
  slotId?: string;
  date: ISODateString;
  status: AttendanceStatus;
  notes?: string;
  markedAt: ISOTimestamp;
}

export interface AcademicHoliday {
  id: string;
  semesterId: string;
  date: ISODateString;
  title: string;
  createdAt: ISOTimestamp;
}

export interface AIImportJob {
  id: string;
  sourceType: 'image' | 'pdf' | 'text';
  fileName?: string;
  rawInputPreview: string;
  status: AIImportStatus;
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
    aiImportJobs: number;
  };
}
