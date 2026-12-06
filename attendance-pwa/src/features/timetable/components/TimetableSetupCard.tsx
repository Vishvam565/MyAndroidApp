import { Badge, Card } from '@/components';

export function TimetableSetupCard() {
  return (
    <Card>
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold text-slate-900">AI Timetable &amp; Weekly Grid</h2>
        <Badge variant="info">Scaffolded</Badge>
      </div>
      <p className="mt-2 text-sm text-slate-600">
        This module will hold weekly recurring class slots and the AI timetable parser workflow
        backed by the <code className="text-xs font-mono">timetableSlots</code> and{' '}
        <code className="text-xs font-mono">aiImportJobs</code> Dexie tables.
      </p>
    </Card>
  );
}
