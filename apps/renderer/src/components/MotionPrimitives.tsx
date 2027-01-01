import type { ReactNode } from 'react';
import type { CaptionCueDto } from '@aivelo/shared';
import { interpolate, spring } from 'remotion';
import { EDITORIAL_THEME } from '../theme.js';

export interface RelativeCaptionCue {
  startSeconds: number;
  endSeconds: number;
  text: string;
}

export function normalizeSceneCaptions(
  captions: CaptionCueDto[] | undefined,
  sceneStartSeconds: number,
  sceneEndSeconds: number,
): RelativeCaptionCue[] {
  if (!captions || captions.length === 0) return [];
  return captions
    .filter((c) => c.endSeconds > sceneStartSeconds && c.startSeconds < sceneEndSeconds)
    .map((c) => ({
      startSeconds: Math.max(0, c.startSeconds - sceneStartSeconds),
      endSeconds: Math.max(0.05, c.endSeconds - sceneStartSeconds),
      text: c.text,
    }));
}

/**
 * Resolves the active diagram node index using Deepgram caption word-overlap when available,
 * falling back to smooth frame-based progression.
 */
export function resolveActiveNodeIndex(params: {
  nodes: string[];
  frame: number;
  fps: number;
  durationInFrames: number;
  captions?: RelativeCaptionCue[];
  startDelayFrames?: number;
}): number {
  const { nodes, frame, fps, durationInFrames, captions, startDelayFrames = 10 } = params;
  if (nodes.length <= 1) return 0;

  const fallbackIdx = Math.min(
    nodes.length - 1,
    Math.floor(
      interpolate(
        frame,
        [startDelayFrames, Math.max(startDelayFrames + 14, durationInFrames * 0.85)],
        [0, nodes.length - 0.01],
        { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' },
      ),
    ),
  );

  if (!captions || captions.length === 0) return fallbackIdx;

  const t = frame / Math.max(1, fps);
  const activeCue = captions.find((c) => t >= c.startSeconds && t <= c.endSeconds);
  if (!activeCue) return fallbackIdx;

  const cueWords = new Set(
    activeCue.text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3),
  );
  if (cueWords.size === 0) return fallbackIdx;

  let bestIdx = -1;
  let bestScore = 0;
  nodes.forEach((node, idx) => {
    const nodeWords = node
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3);
    let score = 0;
    for (const w of nodeWords) {
      if (cueWords.has(w)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestIdx = idx;
    }
  });

  return bestIdx >= 0 ? bestIdx : fallbackIdx;
}

/**
 * Hand-drawn whiteboard SVG underline that sketches itself under a title or key phrase.
 */
export function WhiteboardUnderline({
  frame,
  delay = 8,
  width = 240,
  color = EDITORIAL_THEME.colors.accent,
}: {
  frame: number;
  delay?: number;
  width?: number;
  color?: string;
}) {
  const draw = interpolate(frame, [delay, delay + 18], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const pathLength = width + 32;

  return (
    <svg
      width={width}
      height={20}
      viewBox={`0 0 ${width} 20`}
      style={{ display: 'block', margin: '14px auto 0 auto', overflow: 'visible' }}
    >
      <path
        d={`M 6 13 Q ${width * 0.35} 3, ${width * 0.65} 12 T ${width - 6} 8`}
        fill="none"
        stroke={color}
        strokeWidth="5"
        strokeLinecap="round"
        strokeDasharray={pathLength}
        strokeDashoffset={pathLength * (1 - draw)}
      />
    </svg>
  );
}

/**
 * Vertical whiteboard connector with draw-on stroke, arrowhead, and animated flow token.
 */
export function WhiteboardVerticalFlow({
  frame,
  fps,
  delay,
  isActive,
  label,
}: {
  frame: number;
  fps: number;
  delay: number;
  isActive: boolean;
  label?: string;
}) {
  const draw = interpolate(frame, [delay, delay + 16], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const badgeSpring = spring({
    frame: Math.max(0, frame - (delay + 4)),
    fps,
    config: { damping: 16, stiffness: 130 },
  });
  // Travelling packet loops smoothly while this connector is active
  const pulseCycle = ((frame % 26) / 26);
  const particleY = 4 + pulseCycle * 30;

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 14,
        height: 48,
        opacity: draw,
      }}
    >
      <svg width="28" height="44" viewBox="0 0 28 44" style={{ overflow: 'visible' }}>
        <line
          x1="14"
          y1="2"
          x2="14"
          y2="34"
          stroke={EDITORIAL_THEME.colors.accent}
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeDasharray="36"
          strokeDashoffset={36 * (1 - draw)}
        />
        <path
          d="M6 26 L14 36 L22 26"
          fill="none"
          stroke={EDITORIAL_THEME.colors.accent}
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={draw > 0.7 ? 1 : 0}
        />
        {isActive && draw > 0.85 ? (
          <circle
            cx="14"
            cy={particleY}
            r="5.5"
            fill={EDITORIAL_THEME.colors.accentDeep}
            stroke={EDITORIAL_THEME.colors.white}
            strokeWidth="2"
          />
        ) : null}
      </svg>
      {label ? (
        <span
          style={{
            padding: '5px 14px',
            borderRadius: 999,
            backgroundColor: isActive ? EDITORIAL_THEME.colors.tintStrong : EDITORIAL_THEME.colors.tint,
            color: EDITORIAL_THEME.colors.accentDeep,
            fontSize: EDITORIAL_THEME.type.kicker - 3,
            fontWeight: 700,
            transform: `scale(${0.9 + badgeSpring * 0.1})`,
          }}
        >
          {label}
        </span>
      ) : null}
    </div>
  );
}

/**
 * Gentle kinetic camera rig that subtly zooms & pans toward the active step.
 */
export function KineticCameraRig({
  frame,
  durationInFrames,
  activeIndex,
  totalCount,
  children,
}: {
  frame: number;
  durationInFrames: number;
  activeIndex: number;
  totalCount: number;
  children: ReactNode;
}) {
  const introScale = interpolate(frame, [0, Math.max(18, durationInFrames)], [0.985, 1.018], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const ratio = totalCount > 1 ? activeIndex / (totalCount - 1) : 0.5;
  const panY = (0.5 - ratio) * 16;

  return (
    <div
      style={{
        width: '100%',
        transform: `scale(${introScale}) translateY(${panY}px)`,
        transformOrigin: 'center center',
      }}
    >
      {children}
    </div>
  );
}
