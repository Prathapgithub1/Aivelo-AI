import { Link } from 'react-router-dom';
import { Card } from '@/components/ui/Card';

export function NotFoundPage() {
  return (
    <Card className="mx-auto max-w-md text-center">
      <h1 className="text-2xl font-semibold">404</h1>
      <p className="mt-2 text-sm text-[#202033]/70">The requested page was not found.</p>
      <Link
        to="/"
        className="mt-5 inline-block rounded-xl bg-[#7167F5] px-4 py-2 text-sm font-medium text-white hover:opacity-95"
      >
        Back to Dashboard
      </Link>
    </Card>
  );
}
