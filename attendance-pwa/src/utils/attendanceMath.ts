import { DEFAULT_ATTENDANCE_TARGET } from '@/constants';
import type { AttendanceRecord } from '@/types';

import { calculateAttendanceMetrics } from './attendanceCalculationEngine';

export interface AttendanceStats {
  attended: number;
  conducted: number;
  percentage: number;
  targetPercentage: number;
  isOnTrack: boolean;
  safeBunks: number;
  classesNeededToRecover: number;
}

export interface AttendanceRecordBreakdown extends AttendanceStats {
  presentCount: number;
  absentCount: number;
  cancelledCount: number;
  notMarkedCount: number;
}

/**
 * Pure attendance math utility kept independent from React and IndexedDB.
 */
export function calculateAttendanceStats(
  attended: number,
  conducted: number,
  targetPercentage: number = DEFAULT_ATTENDANCE_TARGET,
): AttendanceStats {
  const clampedTarget = Math.min(Math.max(targetPercentage, 1), 100);

  if (conducted <= 0) {
    return {
      attended: 0,
      conducted: 0,
      percentage: 100,
      targetPercentage: clampedTarget,
      isOnTrack: true,
      safeBunks: 0,
      classesNeededToRecover: 0,
    };
  }

  const percentage = Number(((attended / conducted) * 100).toFixed(2));
  const targetRatio = clampedTarget / 100;
  const isOnTrack = percentage >= clampedTarget;

  const safeBunks = isOnTrack ? Math.max(0, Math.floor(attended / targetRatio - conducted)) : 0;

  const classesNeededToRecover =
    !isOnTrack && targetRatio < 1
      ? Math.max(0, Math.ceil((targetRatio * conducted - attended) / (1 - targetRatio)))
      : 0;

  return {
    attended,
    conducted,
    percentage,
    targetPercentage: clampedTarget,
    isOnTrack,
    safeBunks,
    classesNeededToRecover,
  };
}

/**
 * Delegates to the independent Attendance Calculation Engine while preserving
 * compatibility with existing UI callers.
 */
export function summarizeAttendanceRecords(
  records: readonly (Pick<AttendanceRecord, 'status'> &
    Partial<Pick<AttendanceRecord, 'subjectId' | 'date' | 'slotType'>>)[],
  targetPercentage: number = DEFAULT_ATTENDANCE_TARGET,
): AttendanceRecordBreakdown {
  const metrics = calculateAttendanceMetrics(
    records.map((r) => ({
      subjectId: r.subjectId ?? 'unknown',
      date: r.date ?? '1970-01-01',
      status: r.status,
      slotType: r.slotType,
    })),
    { targetPercentage },
  );

  return {
    attended: metrics.presentCount,
    conducted: metrics.totalEligibleSessions,
    percentage: metrics.totalEligibleSessions === 0 ? 100 : metrics.percentage,
    targetPercentage: metrics.targetPercentage,
    isOnTrack: metrics.isOnTrack,
    safeBunks: metrics.safeBunks,
    classesNeededToRecover: metrics.classesNeededToRecover,
    presentCount: metrics.presentCount,
    absentCount: metrics.absentCount,
    cancelledCount: metrics.cancelledCount,
    notMarkedCount: metrics.pendingCount,
  };
}
