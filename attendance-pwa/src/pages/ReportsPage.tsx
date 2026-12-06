import { PageHeader } from '@/components';
import { ReportsOverviewCard } from '@/features/reports';

export function ReportsPage() {
  return (
    <div>
      <PageHeader title="Reports" subtitle="Subject attendance analytics and exports" />
      <ReportsOverviewCard />
    </div>
  );
}
