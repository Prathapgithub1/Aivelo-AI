import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, ArrowRight, Clock, Eye, EyeOff, Loader2, Lock, Mail } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { authClient } from '@/features/auth/services/auth-client';
import { webEnv } from '@/lib/env';

const signInSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Please enter your work email.')
    .email('Please enter a valid email address.'),
  password: z.string().min(1, 'Please enter your password.'),
});

type SignInFormValues = z.infer<typeof signInSchema>;

interface LocationState {
  from?: {
    pathname?: string;
  };
  reason?: 'idle_timeout';
}

function formatIdleDuration(seconds: number): string {
  if (seconds >= 60 && seconds % 60 === 0) {
    const minutes = seconds / 60;
    return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
  }
  return `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
}

function getSafeAuthErrorMessage(status: number | undefined, code: string | undefined): string {
  if (status === 403 || code === 'FORBIDDEN') {
    return 'Access is restricted to approved internal accounts.';
  }
  if (status === 429 || code === 'TOO_MANY_REQUESTS') {
    return 'Too many sign-in attempts. Please wait a moment and try again.';
  }
  return 'Unable to sign in. Please check your credentials and try again.';
}

export function SignInForm() {
  const navigate = useNavigate();
  const location = useLocation();
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignInFormValues>({
    resolver: zodResolver(signInSchema),
    defaultValues: {
      email: '',
      password: '',
    },
  });

  const locationState = location.state as LocationState | null;
  const idleTimeoutNotice =
    !authError && locationState?.reason === 'idle_timeout'
      ? `You were signed out after ${formatIdleDuration(webEnv.PARCEL_IDLE_TIMEOUT_SECONDS)} of inactivity. Please sign in again.`
      : null;

  const redirectTo =
    locationState?.from?.pathname && locationState.from.pathname !== '/sign-in'
      ? locationState.from.pathname
      : '/';

  const onSubmit = async (values: SignInFormValues) => {
    setAuthError(null);

    try {
      const result = await authClient.signIn.email({
        email: values.email.trim().toLowerCase(),
        password: values.password,
      });

      if (result.error) {
        setAuthError(getSafeAuthErrorMessage(result.error.status, result.error.code));
        return;
      }

      navigate(redirectTo, { replace: true });
    } catch {
      setAuthError('Unable to reach the server. Please try again in a moment.');
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
      {authError ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
          <span>{authError}</span>
        </div>
      ) : idleTimeoutNotice ? (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm text-amber-800"
        >
          <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
          <span>{idleTimeoutNotice}</span>
        </div>
      ) : null}

      <div className="space-y-1.5">
        <label htmlFor="work-email" className="block text-sm font-medium text-[#202033]">
          Work email
        </label>
        <div className="relative">
          <Mail
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#202033]/40"
            aria-hidden="true"
          />
          <input
            id="work-email"
            type="email"
            autoComplete="email"
            placeholder="name@company.com"
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? 'work-email-error' : undefined}
            className={`w-full rounded-xl border bg-white py-2.5 pl-10 pr-3.5 text-sm text-[#202033] placeholder:text-[#202033]/35 transition-colors focus:outline-none focus:ring-2 focus:ring-[#7167F5]/30 ${
              errors.email
                ? 'border-red-300 focus:border-red-400'
                : 'border-[#202033]/15 focus:border-[#7167F5]'
            }`}
            {...register('email')}
          />
        </div>
        {errors.email ? (
          <p id="work-email-error" className="text-xs text-red-600">
            {errors.email.message}
          </p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <label htmlFor="password" className="block text-sm font-medium text-[#202033]">
          Password
        </label>
        <div className="relative">
          <Lock
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#202033]/40"
            aria-hidden="true"
          />
          <input
            id="password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="current-password"
            placeholder="Enter your password"
            aria-invalid={Boolean(errors.password)}
            aria-describedby={errors.password ? 'password-error' : undefined}
            className={`w-full rounded-xl border bg-white py-2.5 pl-10 pr-10 text-sm text-[#202033] placeholder:text-[#202033]/35 transition-colors focus:outline-none focus:ring-2 focus:ring-[#7167F5]/30 ${
              errors.password
                ? 'border-red-300 focus:border-red-400'
                : 'border-[#202033]/15 focus:border-[#7167F5]'
            }`}
            {...register('password')}
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-[#202033]/45 transition-colors hover:text-[#202033]"
          >
            {showPassword ? (
              <EyeOff className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Eye className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
        {errors.password ? (
          <p id="password-error" className="text-xs text-red-600">
            {errors.password.message}
          </p>
        ) : null}
      </div>

      <button
        type="submit"
        disabled={isSubmitting}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#5B50E6] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#4D42D4] focus:outline-none focus:ring-2 focus:ring-[#7167F5]/40 disabled:cursor-not-allowed disabled:opacity-65"
      >
        {isSubmitting ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            <span>Signing in…</span>
          </>
        ) : (
          <>
            <span>Sign In</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </>
        )}
      </button>

      <div className="flex items-center justify-center gap-1.5 border-t border-[#202033]/10 pt-4 text-xs text-[#202033]/55">
        <Lock className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Secure access to your Aivelo workspace.</span>
      </div>
    </form>
  );
}
