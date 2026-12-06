import { PageHeader } from '@/components';
import { AttendanceQuickCard } from '@/features/attendance';

export function AttendancePage() {
  return (
    <div>
      <PageHeader title="Mark Attendance" subtitle="Daily class check-in queue" />
      <AttendanceQuickCard />
    </div>
  );
}
