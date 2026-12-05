import type { ReactNode } from 'react';

interface CardProps {
  children: ReactNode;
  className?: string;
}

export function Card({ children, className = '' }: CardProps) {
  return (
    <div
      className={`rounded-2xl border border-[#202033]/10 bg-white p-6 shadow-sm ${className}`.trim()}
    >
      {children}
    </div>
  );
}
