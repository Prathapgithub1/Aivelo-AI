import type { ReactNode } from 'react';
import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';

interface FadeTransitionProps {
  children: ReactNode;
  durationInFrames?: number;
  type?: 'fade' | 'slide' | 'cut';
}

export function FadeTransition({
  children,
  durationInFrames = 14,
  type = 'fade',
}: FadeTransitionProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  if (type === 'cut') {
    return <div style={{ width: '100%', height: '100%' }}>{children}</div>;
  }

  const p = spring({
    frame,
    fps,
    config: { damping: 18, stiffness: 130 },
    durationInFrames,
  });

  const opacity = interpolate(frame, [0, Math.max(6, Math.floor(durationInFrames * 0.75))], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const translateX = type === 'slide' ? (1 - p) * 72 : 0;
  const translateY = type === 'fade' ? (1 - p) * 18 : 0;
  const scale = 0.97 + p * 0.03;

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        opacity,
        transform: `translate3d(${translateX}px, ${translateY}px, 0) scale(${scale})`,
      }}
    >
      {children}
    </div>
  );
}
