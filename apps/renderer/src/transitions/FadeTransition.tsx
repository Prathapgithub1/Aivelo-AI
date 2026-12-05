import type { ReactNode } from 'react';
import { interpolate, useCurrentFrame } from 'remotion';

interface FadeTransitionProps {
  children: ReactNode;
  durationInFrames?: number;
}

export function FadeTransition({ children, durationInFrames = 12 }: FadeTransitionProps) {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [0, durationInFrames], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return <div style={{ width: '100%', height: '100%', opacity }}>{children}</div>;
}
