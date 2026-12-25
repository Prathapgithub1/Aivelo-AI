import type { ReactNode } from 'react';
import { AbsoluteFill } from 'remotion';
import { EDITORIAL_THEME } from '../theme.js';

interface SceneContainerProps {
  children: ReactNode;
}

export function SceneContainer({ children }: SceneContainerProps) {
  return (
    <AbsoluteFill
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        paddingTop: EDITORIAL_THEME.spacing.safeTop,
        paddingBottom: EDITORIAL_THEME.spacing.safeBottom,
        paddingLeft: EDITORIAL_THEME.spacing.safeHorizontal,
        paddingRight: EDITORIAL_THEME.spacing.safeHorizontal,
        fontFamily: EDITORIAL_THEME.fonts.sans,
        overflow: 'hidden',
      }}
    >
      {children}
    </AbsoluteFill>
  );
}
