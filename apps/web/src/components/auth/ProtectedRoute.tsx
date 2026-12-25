import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { IdleTimeoutGuard } from '@/components/auth/IdleTimeoutGuard';
import { LoadingState } from '@/components/common/LoadingState';
import { useSession } from '@/features/auth/hooks/useSession';

export function ProtectedRoute() {
  const { user, isPending } = useSession();
  const location = useLocation();

  if (isPending) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F7F6F2]">
        <LoadingState label="Verifying your workspace session…" />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/sign-in" state={{ from: location }} replace />;
  }

  return (
    <>
      <Outlet />
      <IdleTimeoutGuard />
    </>
  );
}
