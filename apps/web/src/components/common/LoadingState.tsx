import { Loader2 } from 'lucide-react';

interface LoadingStateProps {
  label?: string;
}

export function LoadingState({ label = 'Loading...' }: LoadingStateProps) {
  return (
    <div className="flex items-center justify-center gap-2.5 py-12 text-sm text-[#202033]/70">
      <Loader2 className="h-4 w-4 animate-spin text-[#7167F5]" />
      <span>{label}</span>
    </div>
  );
}
