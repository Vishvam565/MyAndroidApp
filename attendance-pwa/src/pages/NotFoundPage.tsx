import { Link } from 'react-router-dom';

import { Button, Card } from '@/components';
import { ROUTES } from '@/constants';

export function NotFoundPage() {
  return (
    <Card className="text-center py-8">
      <p className="text-sm font-semibold text-indigo-600">404</p>
      <h1 className="mt-1 text-xl font-bold text-slate-900">Page not found</h1>
      <p className="mt-2 text-sm text-slate-500">
        The route you opened does not exist in this app.
      </p>
      <div className="mt-5">
        <Link to={ROUTES.DASHBOARD}>
          <Button variant="primary">Back to Dashboard</Button>
        </Link>
      </div>
    </Card>
  );
}
