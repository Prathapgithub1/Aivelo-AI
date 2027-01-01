import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import {
  KineticCameraRig,
  resolveActiveNodeIndex,
  WhiteboardUnderline,
} from '../../components/MotionPrimitives.js';
import { EDITORIAL_THEME } from '../../theme.js';
import { extractDiagramSpec, truncateAtWord } from '../content.js';
import type { SceneVisualProps } from '../title-hook/TitleHookScene.js';

export function TimelineScene({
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
    ['Start', 'Build-up', 'Turning point', 'Outcome'],
  );
  const phases = spec.nodes;
  const stepGap = Math.max(10, Math.floor((durationInFrames * 0.56) / Math.max(1, phases.length)));
  const railScale = interpolate(frame, [4, Math.max(20, durationInFrames * 0.65)], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const activeIdx = resolveActiveNodeIndex({
    nodes: phases,
    frame,
    fps,
    durationInFrames,
    captions,
    startDelayFrames: 10,
  });

  return (
    <KineticCameraRig
      frame={frame}
      durationInFrames={durationInFrames}
      activeIndex={activeIdx}
      totalCount={phases.length}
    >
      <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 30 }}>
      <div style={{ textAlign: 'center' }}>
        <h2
          style={{
            margin: 0,
            fontSize: EDITORIAL_THEME.type.headline - 10,
            fontWeight: 800,
            lineHeight: 1.18,
            color: EDITORIAL_THEME.colors.ink,
          }}
        >
          {truncateAtWord(heading, 52)}
        </h2>
        <WhiteboardUnderline frame={frame} delay={6} width={180} />
      </div>

      <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: 30, paddingLeft: 16 }}>
        <div
          style={{
            position: 'absolute',
            left: 52,
            top: 28,
            bottom: 28,
            width: 8,
            borderRadius: 99,
            background: `linear-gradient(180deg, ${EDITORIAL_THEME.colors.borderAccent}, ${EDITORIAL_THEME.colors.accent})`,
            transformOrigin: 'top',
            transform: `scaleY(${railScale})`,
          }}
        />

        {phases.map((phase, idx) => {
          const delay = 6 + idx * stepGap;
          const p = spring({
            frame: Math.max(0, frame - delay),
            fps,
            config: { damping: 16, stiffness: 120 },
          });
          const isActive = idx === activeIdx;

          return (
            <div
              key={`${phase}-${idx}`}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 28,
                position: 'relative',
                opacity: p,
                transform: `translateX(${(1 - p) * 28}px) scale(${isActive ? 1.02 : 1})`,
              }}
            >
              <div
                style={{
                  width: 78,
                  height: 78,
                  borderRadius: '50%',
                  backgroundColor: isActive
                    ? EDITORIAL_THEME.colors.accent
                    : EDITORIAL_THEME.colors.surface,
                  border: `6px solid ${EDITORIAL_THEME.colors.accent}`,
                  color: isActive ? EDITORIAL_THEME.colors.white : EDITORIAL_THEME.colors.accentDeep,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 30,
                  fontWeight: 800,
                  flexShrink: 0,
                  boxShadow: isActive ? '0 0 0 12px rgba(113, 103, 245, 0.2)' : 'none',
                }}
              >
                {idx + 1}
              </div>
              <div
                style={{
                  flex: 1,
                  borderRadius: 26,
                  padding: '24px 32px',
                  backgroundColor: isActive
                    ? EDITORIAL_THEME.colors.surfaceSoft
                    : EDITORIAL_THEME.colors.surface,
                  border: isActive
                    ? `3px solid ${EDITORIAL_THEME.colors.accent}`
                    : `2px solid ${EDITORIAL_THEME.colors.border}`,
                  fontSize: EDITORIAL_THEME.type.body + 2,
                  fontWeight: 700,
                  lineHeight: 1.3,
                  color: EDITORIAL_THEME.colors.ink,
                }}
              >
                {spec.connections[idx] ? (
                  <div
                    style={{
                      fontSize: EDITORIAL_THEME.type.kicker - 2,
                      fontWeight: 700,
                      color: EDITORIAL_THEME.colors.accentDeep,
                      marginBottom: 4,
                    }}
                  >
                    {spec.connections[idx]}
                  </div>
                ) : null}
                {phase}
              </div>
            </div>
          );
        })}
      </div>

      {spec.highlightLabel ? (
        <div
          style={{
            alignSelf: 'center',
            padding: '10px 26px',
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
