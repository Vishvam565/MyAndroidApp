import { PageHeader } from '@/components';
import { BackupStatusCard } from '@/features/backup';

export function BackupPage() {
  return (
    <div>
      <PageHeader title="Backup & Restore" subtitle="Local JSON export and device storage" />
      <BackupStatusCard />
    </div>
  );
}
