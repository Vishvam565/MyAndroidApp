import { Badge, Card } from '@/components';

export function BackupStatusCard() {
  return (
    <Card>
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold text-slate-900">Offline Backup &amp; Restore</h2>
        <Badge variant="info">Scaffolded</Badge>
      </div>
      <p className="mt-2 text-sm text-slate-600">
        This module will export and restore all IndexedDB tables as versioned JSON files and prepare
        native storage hooks for Capacitor.
      </p>
    </Card>
  );
}
