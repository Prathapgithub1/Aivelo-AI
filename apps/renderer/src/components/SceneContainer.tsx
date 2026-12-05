import type { ReactNode } from 'react';
import { AbsoluteFill } from 'remotion';

interface SceneContainerProps {
  children: ReactNode;
}

export function SceneContainer({ children }: SceneContainerProps) {
  return (
    <AbsoluteFill
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontFamily: 'Inter, system-ui, sans-serif',
      }}
    >
      {children}
    </AbsoluteFill>
  );
}
