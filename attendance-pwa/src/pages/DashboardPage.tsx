import { PageHeader } from '@/components';
import { DashboardSummaryCard } from '@/features/dashboard';

export function DashboardPage() {
  return (
    <div>
      <PageHeader title="Dashboard" subtitle="Today's overview and local storage readiness" />
      <DashboardSummaryCard />
    </div>
  );
}
