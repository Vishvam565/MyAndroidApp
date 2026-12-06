import { PageHeader } from '@/components';
import { ROUTES } from '@/constants';
import { BackupStatusCard } from '@/features/backup';

export function BackupPage() {
  return (
    <div>
      <PageHeader
        title="Backup & Restore"
        subtitle="Local JSON export and device storage"
        backTo={ROUTES.PROFILE}
        backLabel="Profile"
      />
      <BackupStatusCard />
    </div>
  );
}
