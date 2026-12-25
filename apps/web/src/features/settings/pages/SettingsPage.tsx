import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { API_CONFIG, type UpdatePreferencesInput, type VoicePresetId } from '@aivelo/shared';
import axios from 'axios';
import {
  AlertCircle,
  CheckCircle2,
  Globe,
  Instagram,
  Loader2,
  LogOut,
  Mic,
  Play,
  Square,
  User,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { LoadingState } from '@/components/common/LoadingState';
import { useSession } from '@/features/auth/hooks/useSession';
import { useVoicePreview } from '@/features/idea/hooks/useVoicePreview';
import { fetchCurrentUser, listVoicePresets, updateMyPreferences } from '@/services/me';

const NARRATOR_LANGUAGES: ReadonlyArray<{ code: 'en' | 'hi' | 'te'; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'Hindi' },
  { code: 'te', label: 'Telugu' },
];

const COMMON_TIMEZONES = [
  'Asia/Kolkata',
  'UTC',
  'Asia/Dubai',
  'Asia/Singapore',
  'Europe/London',
  'Europe/Berlin',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Australia/Sydney',
] as const;

function getBrowserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || API_CONFIG.DEFAULT_TIMEZONE;
  } catch {
    return API_CONFIG.DEFAULT_TIMEZONE;
  }
}

export function SettingsPage() {
  const queryClient = useQueryClient();
  const { signOut, isSigningOut } = useSession();

  const meQuery = useQuery({
    queryKey: ['me'],
    queryFn: fetchCurrentUser,
  });

  const voicesQuery = useQuery({
    queryKey: ['voice-presets'],
    queryFn: listVoicePresets,
  });

  const [selectedVoice, setSelectedVoice] = useState<VoicePresetId | null>(null);
  const [selectedLanguage, setSelectedLanguage] = useState<'en' | 'hi' | 'te'>('en');
  const [timezone, setTimezone] = useState<string>(API_CONFIG.DEFAULT_TIMEZONE);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; message: string } | null>(
    null,
  );
  const hasHydratedRef = useRef(false);
  const isDirtyRef = useRef(false);
  const {
    playingPresetId,
    loadingPresetId,
    sampleNotice,
    setSampleNotice,
    toggleSample,
    stopPreview,
  } = useVoicePreview();

  useEffect(() => {
    if (!meQuery.data || isDirtyRef.current) {
      return;
    }
    const savedVoice =
      (meQuery.data.preferences.defaultVoicePresetId as VoicePresetId | null) ?? null;
    setSelectedVoice(savedVoice);
    setTimezone(meQuery.data.preferences.timezone || API_CONFIG.DEFAULT_TIMEZONE);
    if (!hasHydratedRef.current && voicesQuery.data) {
      const matched = voicesQuery.data.find((p) => p.id === savedVoice);
      if (matched) {
        setSelectedLanguage(matched.language);
      }
      hasHydratedRef.current = true;
    }
  }, [meQuery.data, voicesQuery.data]);

  const saveMutation = useMutation({
    mutationFn: (input: UpdatePreferencesInput) => updateMyPreferences(input),
    onSuccess: async (updatedUser) => {
      isDirtyRef.current = false;
      queryClient.setQueryData(['me'], updatedUser);
      setFeedback({
        kind: 'success',
        message: 'Preferences saved. New projects will use these defaults.',
      });
    },
    onError: (error) => {
      const apiMsg = axios.isAxiosError(error)
        ? (error.response?.data as { error?: { message?: string } } | undefined)?.error?.message
        : undefined;
      setFeedback({
        kind: 'error',
        message: apiMsg || 'Could not save preferences. Please try again.',
      });
    },
  });

  const timezoneOptions = COMMON_TIMEZONES.includes(timezone as (typeof COMMON_TIMEZONES)[number])
    ? COMMON_TIMEZONES
    : [timezone, ...COMMON_TIMEZONES];

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setFeedback(null);
    saveMutation.mutate({
      defaultVoicePresetId: selectedVoice,
      timezone,
    });
  };

  if (meQuery.isLoading || voicesQuery.isLoading) {
    return <LoadingState label="Loading settings…" />;
  }

  if (meQuery.isError || voicesQuery.isError || !meQuery.data || !voicesQuery.data) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-red-200 bg-red-50 p-6 text-center">
        <p className="text-sm font-semibold text-red-700">Could not load your settings.</p>
        <p className="mt-1 text-xs text-red-600">
          Saving is paused until your latest account preferences and voice presets load.
        </p>
        <button
          type="button"
          onClick={() => {
            void meQuery.refetch();
            void voicesQuery.refetch();
          }}
          className="mt-4 rounded-[10px] border border-red-200 bg-white px-4 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
        >
          Retry
        </button>
      </div>
    );
  }

  const visibleVoices = voicesQuery.data.filter((p) => p.language === selectedLanguage);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-aivelo-ink">Settings</h1>
        <p className="mt-1 text-sm text-aivelo-muted">
          Manage your default English, Hindi, or Telugu narrator voice, timezone, and account
          session.
        </p>
      </div>

      {/* Account section */}
      <section className="rounded-2xl border border-aivelo-hairline bg-white p-6 shadow-card">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-aivelo-lavender text-aivelo-primary">
            <User className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-aivelo-ink">Account</h2>
            <p className="text-xs text-aivelo-muted">Approved internal creator workspace</p>
          </div>
        </div>

        <div className="mt-4 flex flex-col justify-between gap-4 border-t border-aivelo-hairline pt-4 sm:flex-row sm:items-center">
          <div>
            <div className="text-sm font-semibold text-aivelo-ink">
              {meQuery.data?.name ?? 'Creator'}
            </div>
            <div className="text-xs text-aivelo-muted">{meQuery.data?.email}</div>
          </div>

          <button
            type="button"
            onClick={() => void signOut()}
            disabled={isSigningOut}
            className="inline-flex items-center justify-center gap-2 rounded-[10px] border border-aivelo-hairline bg-white px-3.5 py-2 text-xs font-semibold text-red-600 transition-colors hover:bg-red-50 disabled:opacity-60"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isSigningOut ? 'Signing out…' : 'Sign out'}</span>
          </button>
        </div>
      </section>

      {/* Preferences form */}
      <form
        onSubmit={handleSubmit}
        className="space-y-6 rounded-2xl border border-aivelo-hairline bg-white p-6 shadow-card"
      >
        <div className="space-y-3">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-aivelo-lavender text-aivelo-primary">
                <Mic className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-aivelo-ink">Default narration voice</h2>
                <p className="text-xs text-aivelo-muted">
                  Applied to new projects only. Existing projects keep their selected voice.
                </p>
              </div>
            </div>

            <div
              role="tablist"
              aria-label="Narrator language"
              className="inline-flex rounded-xl border border-aivelo-hairline bg-white p-1"
            >
              {NARRATOR_LANGUAGES.map((lang) => {
                const active = selectedLanguage === lang.code;
                return (
                  <button
                    key={lang.code}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      if (lang.code !== selectedLanguage) {
                        stopPreview();
                      }
                      setSelectedLanguage(lang.code);
                      setSampleNotice(null);
                    }}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-aivelo-accent text-white shadow-sm'
                        : 'text-aivelo-muted hover:bg-[#F5F4FF] hover:text-aivelo-ink'
                    }`}
                  >
                    {lang.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {visibleVoices.map((preset) => {
              const selected = selectedVoice === preset.id;
              return (
                <div
                  key={preset.id}
                  className={`flex flex-col items-start rounded-xl border p-4 text-left transition-all ${
                    selected
                      ? 'border-aivelo-accent bg-aivelo-lavender/45 ring-2 ring-aivelo-accent/15'
                      : 'border-aivelo-hairline bg-white hover:border-aivelo-active-border hover:bg-aivelo-bg/50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      isDirtyRef.current = true;
                      setFeedback(null);
                      setSelectedVoice(selected ? null : preset.id);
                    }}
                    aria-pressed={selected}
                    className="w-full text-left"
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-aivelo-ink">{preset.label}</span>
                      {selected ? (
                        <CheckCircle2
                          className="h-4 w-4 shrink-0 text-aivelo-primary"
                          aria-hidden="true"
                        />
                      ) : null}
                    </div>
                    <div className="mt-1 text-xs text-aivelo-muted">
                      {preset.language === 'hi'
                        ? 'Hindi'
                        : preset.language === 'te'
                          ? 'Telugu'
                          : 'English'}{' '}
                      · {preset.accent}
                    </div>
                  </button>
                  <div className="mt-3 flex w-full items-center justify-between gap-2">
                    <span className="rounded-full bg-aivelo-bg px-2.5 py-0.5 text-[11px] font-medium text-aivelo-muted">
                      {preset.previewAvailable
                        ? 'Voice configured'
                        : 'Preview unavailable'}
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleSample(preset.id, preset.previewAvailable)}
                      className="inline-flex items-center gap-1 rounded-lg border border-aivelo-hairline bg-white px-2.5 py-1 text-[11px] font-semibold text-aivelo-ink hover:bg-aivelo-bg"
                    >
                      {loadingPresetId === preset.id ? (
                        <>
                          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                          Loading…
                        </>
                      ) : playingPresetId === preset.id ? (
                        <>
                          <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                          Stop
                        </>
                      ) : (
                        <>
                          <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                          Preview
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          {sampleNotice ? (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              {sampleNotice}
            </p>
          ) : null}
        </div>

        <div className="space-y-3 border-t border-aivelo-hairline pt-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-aivelo-lavender text-aivelo-primary">
              <Globe className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-aivelo-ink">Timezone</h2>
              <p className="text-xs text-aivelo-muted">
                Used when displaying timestamps and scheduling Instagram posts (Phase 2).
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <select
              aria-label="Default timezone"
              value={timezone}
              onChange={(e) => {
                isDirtyRef.current = true;
                setFeedback(null);
                setTimezone(e.target.value);
              }}
              className="flex-1 rounded-[10px] border border-aivelo-hairline bg-white px-3.5 py-2.5 text-sm text-aivelo-ink focus:border-aivelo-accent focus:outline-none focus:ring-2 focus:ring-aivelo-accent/20"
            >
              {timezoneOptions.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => {
                isDirtyRef.current = true;
                setFeedback(null);
                setTimezone(getBrowserTimezone());
              }}
              className="rounded-[10px] border border-aivelo-hairline bg-white px-3.5 py-2.5 text-xs font-semibold text-aivelo-ink hover:bg-aivelo-bg"
            >
              Use browser timezone
            </button>
          </div>
        </div>

        {feedback ? (
          <div
            role={feedback.kind === 'error' ? 'alert' : 'status'}
            className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
              feedback.kind === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : 'border-red-200 bg-red-50 text-red-700'
            }`}
          >
            {feedback.kind === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>{feedback.message}</span>
          </div>
        ) : null}

        <div className="flex items-center justify-end border-t border-aivelo-hairline pt-4">
          <button
            type="submit"
            disabled={saveMutation.isPending}
            className="inline-flex h-10 items-center gap-2 rounded-[10px] bg-aivelo-accent px-5 text-sm font-semibold text-white shadow-sm hover:bg-aivelo-accent-hover disabled:opacity-65"
          >
            {saveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            <span>{saveMutation.isPending ? 'Saving…' : 'Save preferences'}</span>
          </button>
        </div>
      </form>

      {/* Instagram placeholder */}
      <section className="rounded-2xl border border-aivelo-hairline bg-white p-6 shadow-card">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-aivelo-lavender text-aivelo-primary">
              <Instagram className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-aivelo-ink">Instagram connection</h2>
              <p className="text-xs text-aivelo-muted">
                Per-user Meta OAuth connection is planned for Phase 2. Video creation and download
                work without Instagram.
              </p>
            </div>
          </div>
          <span className="shrink-0 rounded-full bg-aivelo-bg px-2.5 py-1 text-[11px] font-medium text-aivelo-muted">
            Phase 2
          </span>
        </div>
      </section>
    </div>
  );
}
