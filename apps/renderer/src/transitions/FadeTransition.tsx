import type { ReactNode } from 'react';
import { interpolate, useCurrentFrame } from 'remotion';

interface FadeTransitionProps {
  children: ReactNode;
  durationInFrames?: number;
  type?: 'fade' | 'slide' | 'cut';
}

export function FadeTransition({
  children,
  durationInFrames = 12,
  type = 'fade',
}: FadeTransitionProps) {
  const frame = useCurrentFrame();

  if (type === 'cut') {
    return <div style={{ width: '100%', height: '100%' }}>{children}</div>;
  }

  const opacity = interpolate(frame, [0, durationInFrames], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const translateX =
    type === 'slide'
      ? interpolate(frame, [0, durationInFrames], [60, 0], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        })
      : 0;

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        opacity,
        transform: translateX ? `translateX(${translateX}px)` : undefined,
      }}
    >
      {children}
    </div>
  );
}
