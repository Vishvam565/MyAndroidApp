import { Badge, Card } from '@/components';

export function AttendanceQuickCard() {
  return (
    <Card>
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold text-slate-900">Daily Attendance Check-In</h2>
        <Badge variant="info">Scaffolded</Badge>
      </div>
      <p className="mt-2 text-sm text-slate-600">
        This module will render today&apos;s scheduled classes and record Present, Absent,
        Cancelled, or Excused entries into{' '}
        <code className="text-xs font-mono">attendanceRecords</code>.
      </p>
    </Card>
  );
}
