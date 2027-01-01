import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import {
  KineticCameraRig,
  resolveActiveNodeIndex,
} from '../../components/MotionPrimitives.js';
import { EDITORIAL_THEME } from '../../theme.js';
import { extractDiagramSpec } from '../content.js';
import type { SceneVisualProps } from '../title-hook/TitleHookScene.js';

export function LabeledDiagramScene({
  heading,
  description,
  narration,
  animationCues,
  parameters = {},
  durationInFrames,
  captions,
}: SceneVisualProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const spec = extractDiagramSpec(
    heading,
    description,
    narration,
    animationCues,
    parameters,
    ['Core Component', 'How It Connects', 'Key Outcome'],
    { maxConnections: 4 },
  );
  const items = spec.nodes;

  const coreSpring = spring({ frame, fps, config: { damping: 18, stiffness: 120 } });
  const stepGap = Math.max(10, Math.floor((durationInFrames * 0.55) / Math.max(1, items.length)));
  const activeIdx = resolveActiveNodeIndex({
    nodes: items,
    frame,
    fps,
    durationInFrames,
    captions,
    startDelayFrames: 14,
  });
  const lineProgress = interpolate(frame, [6, 36], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <KineticCameraRig
      frame={frame}
      durationInFrames={durationInFrames}
      activeIndex={activeIdx}
      totalCount={items.length}
    >
      <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 32 }}>
      <div
        style={{
          borderRadius: EDITORIAL_THEME.spacing.cardRadius,
          border: `3px solid ${EDITORIAL_THEME.colors.accent}`,
          background: `linear-gradient(155deg, ${EDITORIAL_THEME.colors.tint} 0%, ${EDITORIAL_THEME.colors.surface} 100%)`,
          padding: '40px 44px',
          textAlign: 'center',
          boxShadow: '0 18px 44px rgba(113, 103, 245, 0.14)',
          transform: `scale(${0.92 + coreSpring * 0.08})`,
          opacity: coreSpring,
        }}
      >
        <div
          style={{
            fontSize: EDITORIAL_THEME.type.kicker,
            fontWeight: 800,
            textTransform: 'uppercase',
            letterSpacing: '0.08em',
            color: EDITORIAL_THEME.colors.accentDeep,
          }}
        >
          {spec.diagramType.replace(/_/g, ' ')}
        </div>
        <div
          style={{
            marginTop: 10,
            fontSize: EDITORIAL_THEME.type.headline - 10,
            fontWeight: 800,
            lineHeight: 1.2,
            color: EDITORIAL_THEME.colors.ink,
          }}
        >
          {spec.centerNode}
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 22, paddingLeft: 44, position: 'relative' }}>
        <div
          style={{
            position: 'absolute',
            left: 10,
            top: 0,
            bottom: 32,
            width: 6,
            borderRadius: 99,
            backgroundColor: EDITORIAL_THEME.colors.accent,
            transformOrigin: 'top',
            transform: `scaleY(${lineProgress})`,
          }}
        />

        {items.map((item, idx) => {
          const delay = 10 + idx * stepGap;
          const p = spring({
            frame: Math.max(0, frame - delay),
            fps,
            config: { damping: 16, stiffness: 120 },
          });
          const isActive = idx === activeIdx;
          const branchDraw = interpolate(frame, [delay, delay + 14], [0, 1], {
            extrapolateLeft: 'clamp',
            extrapolateRight: 'clamp',
          });
          const edgeLabel = spec.connections[idx];

          return (
            <div
              key={`${item}-${idx}`}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 22,
                padding: '26px 32px',
                borderRadius: 26,
                backgroundColor: isActive ? EDITORIAL_THEME.colors.surfaceSoft : EDITORIAL_THEME.colors.surface,
                border: isActive
                  ? `3px solid ${EDITORIAL_THEME.colors.accent}`
                  : `2px solid ${EDITORIAL_THEME.colors.border}`,
                boxShadow: isActive
                  ? '0 14px 36px rgba(113, 103, 245, 0.16)'
                  : '0 10px 28px rgba(32, 32, 51, 0.06)',
                opacity: p,
                transform: `translateX(${(1 - p) * 32}px)`,
                position: 'relative',
              }}
            >
              <svg
                width="34"
                height="24"
                viewBox="0 0 34 24"
                style={{ position: 'absolute', left: -34, top: '50%', marginTop: -12 }}
              >
                <line
                  x1="0"
                  y1="12"
                  x2="26"
                  y2="12"
                  stroke={EDITORIAL_THEME.colors.accent}
                  strokeWidth="5"
                  strokeDasharray="28"
                  strokeDashoffset={28 * (1 - branchDraw)}
                />
                <path
                  d="M19 5 L28 12 L19 19"
                  fill="none"
                  stroke={EDITORIAL_THEME.colors.accent}
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>

              <div
                style={{
                  width: 60,
                  height: 60,
                  borderRadius: '50%',
                  backgroundColor: isActive ? EDITORIAL_THEME.colors.accent : EDITORIAL_THEME.colors.tint,
                  border: `3px solid ${EDITORIAL_THEME.colors.accent}`,
                  color: isActive ? EDITORIAL_THEME.colors.white : EDITORIAL_THEME.colors.accentDeep,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 28,
                  fontWeight: 800,
                  flexShrink: 0,
                }}
              >
                {idx + 1}
              </div>
              <div style={{ flex: 1 }}>
                {edgeLabel ? (
                  <div
                    style={{
                      fontSize: EDITORIAL_THEME.type.kicker - 2,
                      fontWeight: 700,
                      color: EDITORIAL_THEME.colors.accentDeep,
                      marginBottom: 4,
                    }}
                  >
                    {edgeLabel}
                  </div>
                ) : null}
                <div
                  style={{
                    fontSize: EDITORIAL_THEME.type.body,
                    fontWeight: 700,
                    lineHeight: 1.3,
                    color: EDITORIAL_THEME.colors.ink,
                  }}
                >
                  {item}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {spec.highlightLabel ? (
        <div
          style={{
            alignSelf: 'center',
            padding: '12px 28px',
            borderRadius: 999,
            backgroundColor: EDITORIAL_THEME.colors.tint,
            border: `2px solid ${EDITORIAL_THEME.colors.borderAccent}`,
            color: EDITORIAL_THEME.colors.accentDeep,
            fontSize: EDITORIAL_THEME.type.label,
            fontWeight: 800,
          }}
        >
          {spec.highlightLabel}
        </div>
      ) : null}
      </div>
    </KineticCameraRig>
  );
}
