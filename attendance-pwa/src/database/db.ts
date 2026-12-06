import Dexie, { type EntityTable } from 'dexie';

import { DATABASE_NAME, DATABASE_SCHEMA_VERSION } from '@/constants';
import type {
  AcademicHoliday,
  AIImportJob,
  AttendanceRecord,
  Semester,
  StudentProfile,
  Subject,
  TimetableSlot,
} from '@/types';

export class AttendanceDatabase extends Dexie {
  profiles!: EntityTable<StudentProfile, 'id'>;
  semesters!: EntityTable<Semester, 'id'>;
  subjects!: EntityTable<Subject, 'id'>;
  timetableSlots!: EntityTable<TimetableSlot, 'id'>;
  attendanceRecords!: EntityTable<AttendanceRecord, 'id'>;
  holidays!: EntityTable<AcademicHoliday, 'id'>;
  aiImportJobs!: EntityTable<AIImportJob, 'id'>;

  constructor() {
    super(DATABASE_NAME);

    this.version(DATABASE_SCHEMA_VERSION).stores({
      profiles: 'id, updatedAt',
      semesters: 'id, isActive, startDate, endDate',
      subjects: 'id, semesterId, code, name',
      timetableSlots: 'id, semesterId, subjectId, dayOfWeek, startTime',
      attendanceRecords: 'id, semesterId, subjectId, slotId, date, status, [subjectId+date]',
      holidays: 'id, semesterId, date',
      aiImportJobs: 'id, status, createdAt',
    });
  }
}

export const db = new AttendanceDatabase();
