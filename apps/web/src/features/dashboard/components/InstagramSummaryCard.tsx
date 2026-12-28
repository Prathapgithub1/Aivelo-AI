import { useQuery } from '@tanstack/react-query';
import { InstagramConnectionStatus } from '@aivelo/shared';
import { AlertTriangle, ArrowRight, CheckCircle2, Instagram, RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { getInstagramConnection } from '@/services/instagram';

export function InstagramSummaryCard() {
  const igQuery = useQuery({
    queryKey: ['instagram-connection'],
    queryFn: getInstagramConnection,
    retry: false,
  });

  const conn = igQuery.data;
  const status = conn?.status ?? InstagramConnectionStatus.DISCONNECTED;
  const isConnected = status === InstagramConnectionStatus.CONNECTED;
  const needsAttention =
    status === InstagramConnectionStatus.EXPIRED ||
    status === InstagramConnectionStatus.INELIGIBLE;
  const badgeLabel = isConnected
    ? 'Connected'
    : status === InstagramConnectionStatus.EXPIRED
      ? 'Reconnect required'
      : status === InstagramConnectionStatus.INELIGIBLE
        ? 'Ineligible'
        : 'Disconnected';
  const displayHandle = conn?.igUsername
    ? `@${conn.igUsername}`
    : isConnected
      ? 'Connected account'
      : status === InstagramConnectionStatus.EXPIRED
        ? 'Authorization expired'
        : status === InstagramConnectionStatus.INELIGIBLE
          ? 'Account ineligible'
          : 'Not connected';

  return (
    <aside className="flex flex-col justify-between rounded-2xl border border-aivelo-hairline bg-white p-5 shadow-card">
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-aivelo-lavender text-aivelo-primary">
              <Instagram className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="text-sm font-semibold leading-tight text-aivelo-ink">
              Instagram
              <br />
              account
            </div>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium ${
              isConnected
                ? 'bg-emerald-50 text-emerald-700'
                : needsAttention
                  ? 'bg-amber-50 text-amber-800'
                  : 'bg-aivelo-bg text-aivelo-muted'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                isConnected
                  ? 'bg-emerald-500'
                  : needsAttention
                    ? 'bg-amber-500'
                    : 'bg-aivelo-muted/60'
              }`}
              aria-hidden="true"
            />
            {badgeLabel}
          </span>
        </div>

        <div className="flex items-center justify-between rounded-xl border border-aivelo-hairline bg-[#FAF9FF] px-3.5 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-aivelo-lavender text-xs font-semibold text-aivelo-primary">
              IG
            </div>
            <div className="leading-tight">
              <div className="text-xs font-semibold text-aivelo-ink">{displayHandle}</div>
              <div className="text-[11px] text-aivelo-muted">
                {isConnected
                  ? conn?.pageName || 'Professional account'
                  : status === InstagramConnectionStatus.EXPIRED
                    ? 'Reconnect in Settings'
                    : status === InstagramConnectionStatus.INELIGIBLE
                      ? 'Business or Creator required'
                      : 'Connect via Meta OAuth'}
              </div>
            </div>
          </div>
          {isConnected ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
          ) : needsAttention ? (
            <AlertTriangle className="h-4 w-4 text-amber-600" aria-hidden="true" />
          ) : null}
        </div>

        <div className="flex items-start gap-2 text-xs leading-relaxed text-aivelo-muted">
          <RefreshCw className="mt-0.5 h-3.5 w-3.5 shrink-0 text-aivelo-primary/70" aria-hidden="true" />
          <p>
            Auto-sync approved 9:16 reels for direct publishing and scheduling once Meta OAuth is
            connected.
          </p>
        </div>
      </div>

      <div className="mt-5 space-y-2.5 border-t border-aivelo-hairline pt-3.5">
        <Link
          to="/settings"
          className="flex items-center justify-between text-xs font-semibold text-aivelo-primary transition-colors hover:text-aivelo-accent-hover"
        >
          <span>Manage connection</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
        <p className="text-[11px] leading-snug text-aivelo-muted">
          Instagram connection is optional for creating & downloading videos.
        </p>
      </div>
    </aside>
  );
}
