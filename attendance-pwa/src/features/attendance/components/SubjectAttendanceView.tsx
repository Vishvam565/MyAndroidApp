import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';

import {
  Badge,
  Card,
  EmptyState,
  Icon,
  PageHeader,
  ProgressBar,
  ProgressRing,
  SegmentedControl,
  type SegmentOption,
} from '@/components';
import { ROUTES } from '@/constants';
import { useActiveTimetable } from '@/hooks';
import {
  buildEngineSessionsFromSchedule,
  calculateSubjectAttendance,
  getTodayISODate,
} from '@/utils';

type LogFilter = 'all' | 'theory' | 'practical';

const LOG_FILTER_OPTIONS: readonly SegmentOption<LogFilter>[] = [
  { value: 'all', label: 'All Logs' },
  { value: 'theory', label: 'Theory' },
  { value: 'practical', label: 'Practical' },
];

export function SubjectAttendanceView() {
  const { subjectId } = useParams<{ subjectId: string }>();
  const [filter, setFilter] = useState<LogFilter>('all');
  const { semester, subjects, slots, holidays, exceptions, attendanceRecords } =
    useActiveTimetable();

  const subject = (subjectId ? subjects.find((s) => s.id === subjectId) : undefined) ?? subjects[0];
  const todayISO = getTodayISODate();

  const breakdown = useMemo(() => {
    if (!subject) return null;
    const sessions = buildEngineSessionsFromSchedule({
      attendanceRecords,
      slots,
      subjects,
      holidays,
      exceptions,
      anchorDateISO: todayISO,
      lookbackDays: 7,
      semesterStartDate: semester?.startDate,
    });
    return calculateSubjectAttendance(sessions, subject.id, {
      subjectCode: subject.code,
      subjectName: subject.name,
      targetPercentage: subject.targetPercentage ?? 75,
    });
  }, [
    attendanceRecords,
    exceptions,
    holidays,
    semester?.startDate,
    slots,
    subject,
    subjects,
    todayISO,
  ]);

  if (!subject || !breakdown) {
    return (
      <div className="space-y-4">
        <PageHeader title="Subject Attendance" backTo={ROUTES.ATTENDANCE} backLabel="Attendance" />
        <EmptyState
          icon="book"
          title="No verified subject found"
          description="Confirm your timetable and mark attendance to view subject-level history."
        />
      </div>
    );
  }

  const target = breakdown.targetPercentage;
  const overall = breakdown.overall;
  const theory = breakdown.theory;
  const practical = breakdown.practical;

  const subjectRecords = attendanceRecords
    .filter((rec) => rec.subjectId === subject.id && rec.status !== 'NOT_MARKED')
    .sort((a, b) => b.date.localeCompare(a.date));

  const tone = !overall.hasEligibleSessions
    ? 'indigo'
    : overall.percentage >= target
      ? 'success'
      : overall.percentage >= target - 7
        ? 'warning'
        : 'danger';

  const filteredLogs = subjectRecords.filter((rec) => {
    if (filter === 'all') return true;
    if (filter === 'practical') return rec.slotType === 'lab';
    return rec.slotType !== 'lab';
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title={subject.name}
        subtitle={`${subject.code}${subject.instructor ? ` • ${subject.instructor}` : ''}`}
        backTo={ROUTES.ATTENDANCE}
        backLabel="Attendance"
      />

      <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
        <Card className="md:col-span-2">
          <div className="flex items-center justify-between gap-4">
            <div className="space-y-2">
              <Badge variant={tone === 'indigo' ? 'primary' : tone}>
                {!overall.hasEligibleSessions
                  ? 'No Sessions Marked'
                  : overall.isOnTrack
                    ? 'On Track'
                    : 'Below Goal'}
              </Badge>
              <p className="aos-percentage">
                {overall.hasEligibleSessions ? `${overall.percentage.toFixed(1)}%` : '—'}
              </p>
              <p className="text-xs font-medium text-aos-muted">
                {overall.presentCount} of {overall.totalEligibleSessions} eligible attended
                {overall.cancelledCount > 0 ? ` • ${overall.cancelledCount} cancelled` : ''}
                {overall.pendingCount > 0 ? ` • ${overall.pendingCount} pending` : ''}
              </p>
              {overall.hasEligibleSessions ? (
                <p className="pt-1 text-xs font-extrabold text-aos-navy">
                  {overall.isOnTrack
                    ? `Can miss ${overall.safeBunks} more classes safely`
                    : `Attend next ${overall.classesNeededToRecover} classes to reach ${target}%`}
                </p>
              ) : null}
            </div>
            <ProgressRing
              value={overall.hasEligibleSessions ? overall.percentage : 0}
              size={92}
              strokeWidth={8}
              tone={tone}
              label={overall.hasEligibleSessions ? `${Math.round(overall.percentage)}%` : '—'}
              sublabel={`Goal ${target}%`}
            />
          </div>
        </Card>

        <div className="grid grid-cols-2 gap-3 md:grid-cols-1">
          <Card className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-aos-navy">Theory</span>
              <Badge variant={theory.isOnTrack ? 'success' : 'warning'}>
                {theory.hasEligibleSessions ? `${theory.percentage.toFixed(0)}%` : '—'}
              </Badge>
            </div>
            <p className="mt-1.5 text-xs text-aos-muted">
              {theory.presentCount}/{theory.totalEligibleSessions} lectures
            </p>
            <ProgressBar
              value={theory.hasEligibleSessions ? theory.percentage : 0}
              tone={theory.isOnTrack ? 'indigo' : 'warning'}
              height="sm"
              className="mt-2.5"
            />
          </Card>

          <Card className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-aos-navy">Practical</span>
              <Badge variant={practical.isOnTrack ? 'success' : 'warning'}>
                {practical.hasEligibleSessions ? `${practical.percentage.toFixed(0)}%` : '—'}
              </Badge>
            </div>
            <p className="mt-1.5 text-xs text-aos-muted">
              {practical.presentCount}/{practical.totalEligibleSessions} labs
            </p>
            <ProgressBar
              value={practical.hasEligibleSessions ? practical.percentage : 0}
              tone={practical.isOnTrack ? 'blue' : 'warning'}
              height="sm"
              className="mt-2.5"
            />
          </Card>
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-extrabold text-aos-navy">Attendance History</h2>
          <span className="text-xs font-semibold text-aos-muted">
            {filteredLogs.length} record(s)
          </span>
        </div>

        <SegmentedControl
          options={LOG_FILTER_OPTIONS}
          value={filter}
          onChange={setFilter}
          ariaLabel="Filter subject logs"
        />

        {filteredLogs.length === 0 ? (
          <EmptyState
            icon="book"
            title="No attendance logs yet"
            description="Mark sessions on the Attendance screen to build this subject's history."
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {filteredLogs.map((log) => (
              <Card key={log.id} className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-extrabold text-aos-navy">{log.date}</span>
                      <Badge variant={log.slotType === 'lab' ? 'primary' : 'neutral'}>
                        {log.slotType === 'lab' ? 'Practical' : 'Theory'}
                      </Badge>
                    </div>
                    {log.startTime ? (
                      <p className="mt-1 flex items-center gap-1 text-xs text-aos-muted">
                        <Icon name="clock" className="h-3.5 w-3.5" />
                        <span>
                          {log.startTime} – {log.endTime}
                        </span>
                      </p>
                    ) : null}
                  </div>

                  <Badge
                    variant={
                      log.status === 'PRESENT'
                        ? 'success'
                        : log.status === 'ABSENT'
                          ? 'danger'
                          : 'neutral'
                    }
                  >
                    {log.status === 'PRESENT'
                      ? 'Present'
                      : log.status === 'ABSENT'
                        ? 'Absent'
                        : 'Cancelled'}
                  </Badge>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
