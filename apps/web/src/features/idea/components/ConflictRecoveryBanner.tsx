import type { IdeaDraftDto } from '@aivelo/shared';
import { AlertTriangle, RefreshCw, Upload } from 'lucide-react';

interface ConflictRecoveryBannerProps {
  latestDraft: IdeaDraftDto;
  onUseServer: () => void;
  onKeepMine: () => void;
}

export function ConflictRecoveryBanner({
  latestDraft,
  onUseServer,
  onKeepMine,
}: ConflictRecoveryBannerProps) {
  return (
    <div
      role="alert"
      className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"
    >
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" aria-hidden="true" />
        <div className="flex-1 space-y-2">
          <div>
            <h2 className="font-semibold">Save conflict detected (server version v{latestDraft.revision})</h2>
            <p className="mt-0.5 text-xs leading-relaxed text-amber-800">
              Another browser tab or session saved a newer version of this idea draft. Your local
              text has not been lost — choose which version to keep.
            </p>
          </div>

          <div className="rounded-xl border border-amber-200 bg-white/80 px-3 py-2 text-xs text-aivelo-ink">
            <span className="font-semibold">Server topic preview:</span>{' '}
            {latestDraft.topic || <em className="text-aivelo-muted">(empty)</em>}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={onUseServer}
              className="inline-flex items-center gap-1.5 rounded-[10px] border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Use server version
            </button>
            <button
              type="button"
              onClick={onKeepMine}
              className="inline-flex items-center gap-1.5 rounded-[10px] bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              Overwrite with my draft
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
