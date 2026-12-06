import { DATABASE_NAME, DATABASE_SCHEMA_VERSION } from '@/constants';
import { db, ensureDatabaseInitialized } from '@/database';
import type { DatabaseHealthSummary } from '@/types';

export async function getDatabaseHealth(): Promise<DatabaseHealthSummary> {
  await ensureDatabaseInitialized();

  const [
    profiles,
    semesters,
    subjects,
    timetableSlots,
    attendanceRecords,
    holidays,
    timetableExceptions,
    aiImportJobs,
  ] = await Promise.all([
    db.profiles.count(),
    db.semesters.count(),
    db.subjects.count(),
    db.timetableSlots.count(),
    db.attendanceRecords.count(),
    db.holidays.count(),
    db.timetableExceptions.count(),
    db.aiImportJobs.count(),
  ]);

  return {
    isReady: db.isOpen(),
    databaseName: DATABASE_NAME,
    schemaVersion: DATABASE_SCHEMA_VERSION,
    counts: {
      profiles,
      semesters,
      subjects,
      timetableSlots,
      attendanceRecords,
      holidays,
      timetableExceptions,
      aiImportJobs,
    },
  };
}
