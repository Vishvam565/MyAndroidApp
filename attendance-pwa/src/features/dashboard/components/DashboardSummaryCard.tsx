import { Link } from 'react-router-dom';

import { Badge, Button, Card } from '@/components';
import { ROUTES } from '@/constants';
import { useDatabaseHealth } from '@/hooks';
import { formatDisplayDate } from '@/utils';

export function DashboardSummaryCard() {
  const { health, error, isLoading } = useDatabaseHealth();

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
              {formatDisplayDate()}
            </p>
            <h2 className="mt-1 text-lg font-semibold text-slate-900">Foundation Ready</h2>
          </div>
          <Badge variant={error ? 'warning' : 'info'}>PWA + Dexie</Badge>
        </div>
        <p className="mt-2 text-sm text-slate-600">
          Your offline-first Student Attendance &amp; AI Timetable workspace is initialized and
          ready for feature development.
        </p>
        <div className="mt-4 flex gap-2">
          <Link to={ROUTES.TIMETABLE} className="flex-1">
            <Button variant="primary" fullWidth>
              Timetable
            </Button>
          </Link>
          <Link to={ROUTES.ATTENDANCE} className="flex-1">
            <Button variant="secondary" fullWidth>
              Attendance
            </Button>
          </Link>
        </div>
      </Card>

      <Card>
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">Local Database Status</h3>
          {isLoading ? (
            <Badge>Checking...</Badge>
          ) : error ? (
            <Badge variant="warning">Error</Badge>
          ) : (
            <Badge variant="success">Connected</Badge>
          )}
        </div>
        {error ? (
          <p className="mt-2 text-xs text-rose-600">{error}</p>
        ) : health ? (
          <dl className="mt-3 grid grid-cols-2 gap-2 text-xs text-slate-600">
            <div className="rounded-xl bg-slate-50 p-2.5">
              <dt className="text-slate-400">Database</dt>
              <dd className="mt-0.5 font-medium text-slate-800">{health.databaseName}</dd>
            </div>
            <div className="rounded-xl bg-slate-50 p-2.5">
              <dt className="text-slate-400">Schema Version</dt>
              <dd className="mt-0.5 font-medium text-slate-800">v{health.schemaVersion}</dd>
            </div>
            <div className="rounded-xl bg-slate-50 p-2.5">
              <dt className="text-slate-400">Subjects</dt>
              <dd className="mt-0.5 font-medium text-slate-800">{health.counts.subjects}</dd>
            </div>
            <div className="rounded-xl bg-slate-50 p-2.5">
              <dt className="text-slate-400">Timetable Slots</dt>
              <dd className="mt-0.5 font-medium text-slate-800">{health.counts.timetableSlots}</dd>
            </div>
          </dl>
        ) : null}
      </Card>
    </div>
  );
}
