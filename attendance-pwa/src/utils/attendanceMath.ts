import { DEFAULT_ATTENDANCE_TARGET } from '@/constants';

export interface AttendanceStats {
  attended: number;
  conducted: number;
  percentage: number;
  targetPercentage: number;
  isOnTrack: boolean;
  safeBunks: number;
  classesNeededToRecover: number;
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
