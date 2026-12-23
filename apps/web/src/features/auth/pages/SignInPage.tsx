import { Lock, Sparkles } from 'lucide-react';
import { Navigate, useLocation } from 'react-router-dom';
import { LoadingState } from '@/components/common/LoadingState';
import { AiveloLogo } from '@/components/ui/AiveloLogo';
import { SignInForm } from '@/features/auth/components/SignInForm';
import { useSession } from '@/features/auth/hooks/useSession';

const WAVEFORM_BARS = [
  14, 24, 18, 28, 12, 22, 26, 16, 20, 30, 14, 24, 18, 12, 26, 20, 14, 22, 16, 12,
];

export function SignInPage() {
  const { user, isPending } = useSession();
  const location = useLocation();
  const fromPath = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname;

  if (isPending) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F7F6F2]">
        <LoadingState label="Checking session…" />
      </div>
    );
  }

  if (user) {
    const target = fromPath && fromPath !== '/sign-in' ? fromPath : '/';
    return <Navigate to={target} replace />;
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#F7F6F2] text-[#202033]">
      <main className="mx-auto flex w-full max-w-6xl flex-1 items-center px-6 py-10 lg:px-10">
        <div className="grid w-full grid-cols-1 items-center gap-12 lg:grid-cols-[1.15fr_0.85fr] lg:gap-16">
          {/* Left hero & studio preview column */}
          <section className="hidden space-y-8 lg:block" aria-label="About Aivelo">
            <div className="flex items-center gap-3">
              <AiveloLogo variant="light" size={40} className="shrink-0" />
              <span className="text-xl font-semibold tracking-tight text-[#202033]">Aivelo</span>
            </div>

            <div className="space-y-4">
              <h1 className="text-5xl font-bold leading-[1.08] tracking-tight text-[#202033]">
                Create. Explain.
                <br />
                Inspire.
              </h1>
              <p className="max-w-md text-base leading-relaxed text-[#202033]/65">
                Turn your ideas into engaging educational videos with the power of AI.
              </p>
            </div>

            {/* Minimal studio preview illustration */}
            <div className="max-w-lg rounded-2xl border border-[#202033]/10 bg-white p-4 shadow-sm">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-1.5" aria-hidden="true">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#202033]/15" />
                  <span className="h-2.5 w-2.5 rounded-full bg-[#202033]/15" />
                  <span className="h-2.5 w-2.5 rounded-full bg-[#202033]/15" />
                </div>
                <span className="rounded-full bg-[#EEECFF] px-3 py-1 text-xs font-medium text-[#5B50E6]">
                  AI Storyboard Studio
                </span>
              </div>

              <div className="relative flex h-56 items-center justify-center overflow-hidden rounded-xl border border-[#202033]/5 bg-gradient-to-br from-[#F4F1EA] via-[#FBF9F5] to-[#EEECFF]/60">
                {/* Concentric editorial rings */}
                <div
                  className="absolute h-44 w-44 rounded-full border border-[#7167F5]/20"
                  aria-hidden="true"
                />
                <div
                  className="absolute h-28 w-28 rounded-full border border-[#7167F5]/30"
                  aria-hidden="true"
                />
                <div
                  className="relative flex h-14 w-14 items-center justify-center rounded-2xl border border-[#7167F5]/30 bg-white shadow-sm"
                  aria-hidden="true"
                >
                  <Sparkles className="h-6 w-6 text-[#5B50E6]" />
                </div>

                {/* Decorative geometry accent dots */}
                <span
                  className="absolute left-12 top-1/2 h-4 w-4 rotate-12 rounded-md bg-[#7167F5]/25"
                  aria-hidden="true"
                />
                <span
                  className="absolute right-16 top-14 h-3 w-3 rounded-full bg-[#5B50E6]/35"
                  aria-hidden="true"
                />
                <span
                  className="absolute bottom-14 left-24 h-3 w-3 rotate-45 rounded-sm bg-[#202033]/15"
                  aria-hidden="true"
                />

                {/* Top status pill */}
                <div className="absolute left-3 top-3 flex items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-1 text-xs font-medium text-[#202033] shadow-sm">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#5B50E6]" aria-hidden="true" />
                  <span>Scene 02 • Rendering</span>
                </div>

                {/* Bottom voiceover sync pill */}
                <div className="absolute bottom-3 right-3 flex items-center gap-2 rounded-xl border border-[#202033]/10 bg-white/95 px-3 py-1.5 shadow-sm">
                  <div className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#EEECFF] text-[#5B50E6]">
                    <Lock className="h-3 w-3" aria-hidden="true" />
                  </div>
                  <div className="text-[11px] leading-tight">
                    <div className="font-semibold text-[#202033]">Voiceover Sync</div>
                    <div className="text-[#202033]/55">00:14 — 00:28</div>
                  </div>
                </div>
              </div>

              {/* Audio waveform & scrub bar */}
              <div className="mt-3 rounded-xl bg-[#F7F6F2] px-3 py-2.5">
                <div className="flex h-7 items-center justify-between gap-1" aria-hidden="true">
                  {WAVEFORM_BARS.map((height, index) => (
                    <span
                      key={index}
                      className={`w-1 rounded-full ${
                        index < 10 ? 'bg-[#5B50E6]/80' : 'bg-[#7167F5]/30'
                      }`}
                      style={{ height: `${height}px` }}
                    />
                  ))}
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#EEECFF]">
                  <div className="h-full w-1/2 rounded-full bg-[#5B50E6]" />
                </div>
              </div>
            </div>

            <p className="flex items-center gap-2 text-sm text-[#202033]/55">
              <span className="h-1.5 w-1.5 rounded-full bg-[#5B50E6]" aria-hidden="true" />
              <span>Your ideas deserve to be seen.</span>
            </p>
          </section>

          {/* Right sign-in card column */}
          <section className="mx-auto w-full max-w-md">
            <div className="mb-6 flex items-center justify-center gap-2.5 lg:hidden">
              <AiveloLogo variant="light" size={36} className="shrink-0" />
              <span className="text-xl font-semibold tracking-tight text-[#202033]">Aivelo</span>
            </div>

            <div className="rounded-2xl border border-[#202033]/10 bg-white p-8 shadow-sm">
              <div className="mb-6 space-y-1.5">
                <h2 className="text-2xl font-bold tracking-tight text-[#202033]">
                  Welcome back <span aria-hidden="true">👋</span>
                </h2>
                <p className="text-sm text-[#202033]/60">
                  Sign in to continue creating with Aivelo.
                </p>
              </div>

              <SignInForm />
            </div>
          </section>
        </div>
      </main>

      <footer className="border-t border-[#202033]/10 bg-white/60">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-6 py-4 text-xs text-[#202033]/50 sm:flex-row lg:px-10">
          <span>© 2026 Aivelo. Internal SaaS Platform.</span>
          <div className="flex items-center gap-5">
            <span>Privacy Policy</span>
            <span>Terms of Service</span>
            <span>Internal Support</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
