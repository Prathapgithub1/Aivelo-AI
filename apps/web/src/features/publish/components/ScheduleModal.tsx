import { useEffect, useState } from 'react';
import { CalendarClock, Loader2, X } from 'lucide-react';

const COMMON_TIMEZONES = [
  'Asia/Kolkata',
  'UTC',
  'America/New_York',
  'America/Los_Angeles',
  'Europe/London',
  'Asia/Singapore',
  'Asia/Dubai',
];

function getTimeZoneOffsetMs(date: Date, timeZone: string): number {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(date);
  const read = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(
    read('year'),
    read('month') - 1,
    read('day'),
    read('hour'),
    read('minute'),
    read('second'),
  );
  const truncatedMs = Math.floor(date.getTime() / 1000) * 1000;
  return asUtc - truncatedMs;
}

export function formatIsoInTimeZone(iso: string | undefined, timeZone: string): string {
  const parsed = iso ? new Date(iso) : new Date(Date.now() + 60 * 60_000);
  const date = Number.isNaN(parsed.getTime()) ? new Date(Date.now() + 60 * 60_000) : parsed;
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    const parts = formatter.formatToParts(date);
    const read = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
    return `${read('year')}-${read('month')}-${read('day')}T${read('hour')}:${read('minute')}`;
  } catch {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }
}

export function zonedDatetimeToUtcIso(localDatetime: string, timeZone: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(localDatetime.trim());
  if (!match) return null;
  const [, y, mo, d, h, mi] = match;
  const naiveUtc = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), 0);
  if (Number.isNaN(naiveUtc)) return null;
  try {
    const pass1 = naiveUtc - getTimeZoneOffsetMs(new Date(naiveUtc), timeZone);
    const pass2 = naiveUtc - getTimeZoneOffsetMs(new Date(pass1), timeZone);
    return new Date(pass2).toISOString();
  } catch {
    return null;
  }
}

export interface ScheduleModalProps {
  open: boolean;
  mode: 'create' | 'reschedule';
  initialCaption: string;
  initialScheduledAt?: string;
  initialTimezone?: string;
  igUsername?: string | null;
  isSubmitting: boolean;
  errorMessage: string | null;
  onClose: () => void;
  onSubmit: (values: { scheduledAt: string; timezone: string; caption: string }) => void;
}

export function ScheduleModal({
  open,
  mode,
  initialCaption,
  initialScheduledAt,
  initialTimezone,
  igUsername,
  isSubmitting,
  errorMessage,
  onClose,
  onSubmit,
}: ScheduleModalProps) {
  const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
  const [timezone, setTimezone] = useState(() => initialTimezone || browserTz);
  const [localDatetime, setLocalDatetime] = useState(() =>
    formatIsoInTimeZone(initialScheduledAt, initialTimezone || browserTz),
  );
  const [caption, setCaption] = useState(initialCaption);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const nextTz = initialTimezone || browserTz;
    setTimezone(nextTz);
    setLocalDatetime(formatIsoInTimeZone(initialScheduledAt, nextTz));
    setCaption(initialCaption);
    setLocalError(null);
  }, [open, initialScheduledAt, initialTimezone, initialCaption, browserTz]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const tzOptions = COMMON_TIMEZONES.includes(timezone)
    ? COMMON_TIMEZONES
    : [timezone, ...COMMON_TIMEZONES];

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setLocalError(null);
    const utcIso = zonedDatetimeToUtcIso(localDatetime, timezone);
    if (!utcIso) {
      setLocalError('Please choose a valid date, time, and timezone.');
      return;
    }
    if (Date.parse(utcIso) <= Date.now()) {
      setLocalError('Scheduled time must be in the future.');
      return;
    }
    onSubmit({
      scheduledAt: utcIso,
      timezone,
      caption: caption.trim(),
    });
  };

  const previewUtcIso = zonedDatetimeToUtcIso(localDatetime, timezone);
  const displayError = localError || errorMessage;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="schedule-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-2xl border border-aivelo-hairline bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-aivelo-lavender text-aivelo-primary">
              <CalendarClock className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 id="schedule-modal-title" className="text-base font-bold text-aivelo-ink">
                {mode === 'create' ? 'Schedule Instagram Reel' : 'Reschedule Instagram Reel'}
              </h2>
              {igUsername ? (
                <p className="text-xs text-aivelo-muted">Target: @{igUsername}</p>
              ) : null}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close schedule modal"
            className="rounded-lg p-1 text-aivelo-muted hover:bg-aivelo-bg hover:text-aivelo-ink"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="schedule-datetime" className="text-xs font-semibold text-aivelo-ink">
              Publish date &amp; time
            </label>
            <input
              id="schedule-datetime"
              type="datetime-local"
              required
              value={localDatetime}
              onChange={(e) => setLocalDatetime(e.target.value)}
              className="w-full rounded-xl border border-aivelo-hairline bg-[#FAF9FF] px-3 py-2 text-sm text-aivelo-ink focus:border-aivelo-accent focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="schedule-timezone" className="text-xs font-semibold text-aivelo-ink">
              Timezone (IANA)
            </label>
            <select
              id="schedule-timezone"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              className="w-full rounded-xl border border-aivelo-hairline bg-[#FAF9FF] px-3 py-2 text-sm text-aivelo-ink focus:border-aivelo-accent focus:outline-none"
            >
              {tzOptions.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
            {previewUtcIso ? (
              <p className="text-[11px] text-aivelo-muted">
                UTC equivalent:{' '}
                <span className="font-mono text-aivelo-ink">
                  {previewUtcIso.replace('T', ' ').slice(0, 16)} UTC
                </span>
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="schedule-caption" className="text-xs font-semibold text-aivelo-ink">
                Caption
              </label>
              <span className="text-[11px] text-aivelo-muted">{caption.length} / 2,200</span>
            </div>
            <textarea
              id="schedule-caption"
              rows={3}
              maxLength={2200}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              className="w-full rounded-xl border border-aivelo-hairline bg-[#FAF9FF] p-3 text-sm text-aivelo-ink focus:border-aivelo-accent focus:outline-none"
            />
          </div>

          <p className="rounded-xl bg-aivelo-bg px-3 py-2 text-[11px] leading-relaxed text-aivelo-muted">
            Schedules are claimed atomically at the scheduled time. If the worker is offline for
            more than 15 minutes past the target window, the schedule is marked failed rather than
            posting late unexpectedly.
          </p>

          {displayError ? (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
            >
              {displayError}
            </div>
          ) : null}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-[10px] border border-aivelo-hairline bg-white px-4 py-2 text-xs font-semibold text-aivelo-ink hover:bg-aivelo-bg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center gap-1.5 rounded-[10px] bg-aivelo-accent px-4 py-2 text-xs font-semibold text-white hover:bg-aivelo-accent-hover disabled:opacity-60"
            >
              {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              <span>{mode === 'create' ? 'Confirm schedule' : 'Save schedule'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
