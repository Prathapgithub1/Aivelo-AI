import { useQuery } from '@tanstack/react-query';
import { VIDEO_SPECS } from '@aivelo/shared';
import { Card } from '@/components/ui/Card';
import { LoadingState } from '@/components/common/LoadingState';
import { fetchApiHealth } from '@/services/health';

export function DashboardPage() {
  const { data: health, isLoading, isError } = useQuery({
    queryKey: ['api-health'],
    queryFn: fetchApiHealth,
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Studio Dashboard</h1>
        <p className="mt-1 text-sm text-[#202033]/70">
          Transform ideas into 9:16 educational explainer videos ({VIDEO_SPECS.WIDTH}x
          {VIDEO_SPECS.HEIGHT} @ {VIDEO_SPECS.FPS} FPS).
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <h2 className="text-base font-semibold">Workflow Pipeline</h2>
          <ol className="mt-3 space-y-2 text-sm text-[#202033]/80">
            <li>1. Idea / Topic</li>
            <li>2. Review Storyboard</li>
            <li>3. Generate Video</li>
            <li>4. Review and Approve Video</li>
            <li>5. Publish (Phase 2)</li>
          </ol>
        </Card>

        <Card>
          <h2 className="text-base font-semibold">API Connection</h2>
          {isLoading ? (
            <LoadingState label="Checking API health..." />
          ) : isError ? (
            <p className="mt-3 text-sm text-[#202033]/70">
              API is not reachable yet. Start <code className="rounded bg-[#EEECFF] px-1.5 py-0.5">@aivelo/api</code> to connect.
            </p>
          ) : (
            <div className="mt-3 space-y-1 text-sm text-[#202033]/80">
              <p>
                Status: <span className="font-medium text-[#7167F5]">{health?.status}</span>
              </p>
              <p>Service: {health?.service}</p>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
