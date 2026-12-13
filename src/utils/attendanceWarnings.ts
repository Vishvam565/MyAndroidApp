import type { AttendanceMetrics, OverallAttendanceReport } from '@/utils/attendanceCalculationEngine';

export interface AttendanceWarningItem {
  id: string;
  scope: 'overall' | 'theory' | 'practical' | 'subject';
  subjectId?: string;
  label: string;
  percentage: number;
  threshold: number;
  deficitPercent: number;
  countedSessions: number;
  presentCount: number;
  absentCount: number;
  explanation: string;
  recoveryHint: string;
}

function createWarningItem(params: {
  id: string;
  scope: AttendanceWarningItem['scope'];
  subjectId?: string;
  label: string;
  metrics: AttendanceMetrics;
  threshold: number;
}): AttendanceWarningItem | null {
  const { metrics, threshold } = params;
  if (!metrics.hasEligibleSessions || metrics.percentage >= threshold) {
    return null;
  }

  const deficitPercent = Number((threshold - metrics.percentage).toFixed(1));
  const absenceWord = metrics.absentCount === 1 ? 'absence' : 'absences';
  const sessionWord = metrics.totalEligibleSessions === 1 ? 'session' : 'sessions';

  const explanation =
    `${metrics.absentCount} ${absenceWord} out of ${metrics.totalEligibleSessions} counted ${sessionWord} ` +
    `dropped ${params.label} attendance to ${metrics.percentage.toFixed(1)}% (${deficitPercent.toFixed(1)}% below ${threshold}%).`;

  const recoveryHint =
    metrics.classesNeededToRecover > 0
      ? `Attend the next ${metrics.classesNeededToRecover} consecutive ${metrics.classesNeededToRecover === 1 ? 'class' : 'classes'} to reach ${threshold}%.`
      : `Additional attended sessions are needed to reach ${threshold}%.`;

  return {
    id: params.id,
    scope: params.scope,
    subjectId: params.subjectId,
    label: params.label,
    percentage: metrics.percentage,
    threshold,
    deficitPercent,
    countedSessions: metrics.totalEligibleSessions,
    presentCount: metrics.presentCount,
    absentCount: metrics.absentCount,
    explanation,
    recoveryHint,
  };
}

export function buildAttendanceWarnings(
  report: OverallAttendanceReport,
  threshold: number,
): AttendanceWarningItem[] {
  const warnings: AttendanceWarningItem[] = [];

  const overallWarn = createWarningItem({
    id: 'warn-overall',
    scope: 'overall',
    label: 'Overall',
    metrics: report.overall,
    threshold,
  });
  if (overallWarn) warnings.push(overallWarn);

  for (const sub of report.subjects) {
    const subThreshold = sub.targetPercentage || threshold;
    const subWarn = createWarningItem({
      id: `warn-sub-${sub.subjectId}`,
      scope: 'subject',
      subjectId: sub.subjectId,
      label: `${sub.subjectCode} ${sub.subjectName}`,
      metrics: sub.overall,
      threshold: subThreshold,
    });
    if (subWarn) warnings.push(subWarn);
  }

  return warnings;
}
