import { PageHeader } from '@/components';
import { TimetableSetupCard } from '@/features/timetable';

export function TimetablePage() {
  return (
    <div>
      <PageHeader title="Timetable" subtitle="Weekly schedule and AI import workspace" />
      <TimetableSetupCard />
    </div>
  );
}
