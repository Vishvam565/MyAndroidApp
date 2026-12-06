import { useLiveQuery } from 'dexie-react-hooks';

import { db } from '@/database';
import { getActiveTimetable, type ActiveTimetableData } from '@/services';
import type { AcademicHoliday, AttendanceRecord, TimetableException } from '@/types';

interface FullTimetableData extends ActiveTimetableData {
  holidays: AcademicHoliday[];
  exceptions: TimetableException[];
  attendanceRecords: AttendanceRecord[];
}

interface LiveTimetableSnapshot {
  data: FullTimetableData;
  error: string | null;
}

export interface UseActiveTimetableResult extends FullTimetableData {
  isLoading: boolean;
  error: string | null;
  hasConfirmedTimetable: boolean;
}

const EMPTY_DATA: FullTimetableData = {
  semester: null,
  subjects: [],
  slots: [],
  holidays: [],
  exceptions: [],
  attendanceRecords: [],
};

export function useActiveTimetable(): UseActiveTimetableResult {
  const snapshot = useLiveQuery<LiveTimetableSnapshot | undefined>(async () => {
    try {
      const base = await getActiveTimetable();
      if (!base.semester) {
        return { data: EMPTY_DATA, error: null };
      }

      const [holidays, exceptions, attendanceRecords] = await Promise.all([
        db.holidays.where('semesterId').equals(base.semester.id).toArray(),
        db.timetableExceptions.where('semesterId').equals(base.semester.id).toArray(),
        db.attendanceRecords.where('semesterId').equals(base.semester.id).toArray(),
      ]);

      return {
        data: {
          ...base,
          holidays,
          exceptions,
          attendanceRecords,
        },
        error: null,
      };
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Failed to load verified timetable from IndexedDB.';
      return {
        data: EMPTY_DATA,
        error: message,
      };
    }
  }, []);

  const data = snapshot?.data ?? EMPTY_DATA;

  return {
    ...data,
    isLoading: snapshot === undefined,
    error: snapshot?.error ?? null,
    hasConfirmedTimetable: data.slots.length > 0,
  };
}
