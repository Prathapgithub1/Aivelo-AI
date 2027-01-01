import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import {
  KineticCameraRig,
  resolveActiveNodeIndex,
  WhiteboardUnderline,
} from '../../components/MotionPrimitives.js';
import { EDITORIAL_THEME } from '../../theme.js';
import { extractDiagramSpec, truncateAtWord } from '../content.js';
import type { SceneVisualProps } from '../title-hook/TitleHookScene.js';

export function StepSequenceScene({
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
    ['Identify the core problem', 'Break it into clear steps', 'Verify the result'],
  );
  const steps = spec.nodes;
  const stepGap = Math.max(10, Math.floor((durationInFrames * 0.56) / Math.max(1, steps.length)));
  const activeIdx = resolveActiveNodeIndex({
    nodes: steps,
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
      totalCount={steps.length}
    >
      <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 32 }}>
      <div style={{ textAlign: 'center' }}>
        <span
          style={{
            display: 'inline-block',
            padding: '6px 18px',
            borderRadius: 999,
            backgroundColor: EDITORIAL_THEME.colors.tint,
            color: EDITORIAL_THEME.colors.accentDeep,
            fontSize: EDITORIAL_THEME.type.kicker - 2,
            fontWeight: 800,
            textTransform: 'uppercase',
            letterSpacing: '0.07em',
          }}
        >
          Step {activeIdx + 1} of {steps.length}
        </span>
        <h2
          style={{
            margin: '12px 0 0 0',
            fontSize: EDITORIAL_THEME.type.headline - 8,
            fontWeight: 800,
            lineHeight: 1.18,
            color: EDITORIAL_THEME.colors.ink,
          }}
        >
          {truncateAtWord(heading, 52)}
        </h2>
        <WhiteboardUnderline frame={frame} delay={6} width={180} />
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 24, position: 'relative' }}>
        <div
          style={{
            position: 'absolute',
            left: 38,
            top: 32,
            bottom: 32,
            width: 6,
            borderRadius: 99,
            background: `linear-gradient(180deg, ${EDITORIAL_THEME.colors.accent}, ${EDITORIAL_THEME.colors.border})`,
            transformOrigin: 'top',
            transform: `scaleY(${interpolate(frame, [4, Math.max(24, durationInFrames * 0.6)], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })})`,
          }}
        />
        {steps.map((step, idx) => {
          const delay = 6 + idx * stepGap;
          const p = spring({
            frame: Math.max(0, frame - delay),
            fps,
            config: { damping: 16, stiffness: 120 },
          });
          const isActive = idx === activeIdx;
          const isCompleted = idx < activeIdx;

          return (
            <div
              key={`${step}-${idx}`}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 26,
                position: 'relative',
                opacity: p,
                transform: `translateY(${(1 - p) * 26}px) scale(${isActive ? 1.02 : 1})`,
              }}
            >
              <div
                style={{
                  width: 80,
                  height: 80,
                  borderRadius: '50%',
                  backgroundColor: isActive
                    ? EDITORIAL_THEME.colors.accent
                    : isCompleted
                      ? EDITORIAL_THEME.colors.tintStrong
                      : EDITORIAL_THEME.colors.tint,
                  color: isActive ? EDITORIAL_THEME.colors.white : EDITORIAL_THEME.colors.accentDeep,
                  border: `3px solid ${EDITORIAL_THEME.colors.accent}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 32,
                  fontWeight: 800,
                  flexShrink: 0,
                  boxShadow: isActive ? '0 0 0 12px rgba(113, 103, 245, 0.18)' : 'none',
                }}
              >
                {idx + 1}
              </div>
              <div
                style={{
                  flex: 1,
                  borderRadius: 28,
                  padding: '24px 32px',
                  backgroundColor: isActive
                    ? EDITORIAL_THEME.colors.surfaceSoft
                    : EDITORIAL_THEME.colors.surface,
                  border: isActive
                    ? `3px solid ${EDITORIAL_THEME.colors.accent}`
                    : `2px solid ${EDITORIAL_THEME.colors.border}`,
                  fontSize: EDITORIAL_THEME.type.body + 2,
                  fontWeight: 700,
                  lineHeight: 1.32,
                  color: EDITORIAL_THEME.colors.ink,
                  boxShadow: isActive
                    ? '0 14px 36px rgba(113, 103, 245, 0.16)'
                    : '0 10px 26px rgba(32, 32, 51, 0.05)',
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
                {step}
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
