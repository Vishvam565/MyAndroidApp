import { Badge, Card } from '@/components';

export function ReportsOverviewCard() {
  return (
    <Card>
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold text-slate-900">Attendance Reports</h2>
        <Badge variant="info">Scaffolded</Badge>
      </div>
      <p className="mt-2 text-sm text-slate-600">
        This module will provide subject-wise breakdowns, safe-bunk forecasts, and exportable
        attendance history powered by{' '}
        <code className="text-xs font-mono">calculateAttendanceStats</code>.
      </p>
    </Card>
  );
}
