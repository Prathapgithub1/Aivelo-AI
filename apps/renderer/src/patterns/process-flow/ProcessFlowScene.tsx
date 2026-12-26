import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { EDITORIAL_THEME } from '../../theme.js';
import { extractDiagramSpec, truncateAtWord } from '../content.js';
import type { SceneVisualProps } from '../title-hook/TitleHookScene.js';

export function ProcessFlowScene({
  heading,
  description,
  narration,
  animationCues,
  parameters = {},
  durationInFrames,
}: SceneVisualProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const spec = extractDiagramSpec(
    heading,
    description,
    narration,
    animationCues,
    parameters,
    ['Start input', 'Transform step', 'Final result'],
  );
  const steps = spec.nodes;
  const stepGap = Math.max(10, Math.floor((durationInFrames * 0.56) / Math.max(1, steps.length)));
  const activeIdx = Math.min(
    steps.length - 1,
    Math.floor(
      interpolate(frame, [10, Math.max(24, durationInFrames * 0.85)], [0, steps.length - 0.01], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      }),
    ),
  );

  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ textAlign: 'center', marginBottom: 10 }}>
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
          Process Flow · Step {activeIdx + 1}/{steps.length}
        </span>
        <h2
          style={{
            margin: '12px 0 0 0',
            fontSize: EDITORIAL_THEME.type.headline - 10,
            fontWeight: 800,
            lineHeight: 1.18,
            color: EDITORIAL_THEME.colors.ink,
          }}
        >
          {truncateAtWord(heading, 52)}
        </h2>
      </div>

      {steps.map((step, idx) => {
        const delay = 6 + idx * stepGap;
        const p = spring({
          frame: Math.max(0, frame - delay),
          fps,
          config: { damping: 16, stiffness: 120 },
        });
        const isLast = idx === steps.length - 1;
        const isActive = idx === activeIdx;
        const arrowDraw = interpolate(frame, [delay + 6, delay + 20], [0, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        });
        const edgeLabel = spec.connections[idx];

        return (
          <div
            key={`${step}-${idx}`}
            style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}
          >
            <div
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                gap: 24,
                padding: '22px 32px',
                borderRadius: EDITORIAL_THEME.spacing.cardRadius,
                border: isActive
                  ? `4px solid ${EDITORIAL_THEME.colors.accent}`
                  : isLast
                    ? `2px solid ${EDITORIAL_THEME.colors.borderAccent}`
                    : `2px solid ${EDITORIAL_THEME.colors.border}`,
                background: isActive
                  ? `linear-gradient(135deg, ${EDITORIAL_THEME.colors.tint} 0%, ${EDITORIAL_THEME.colors.surface} 100%)`
                  : EDITORIAL_THEME.colors.surface,
                boxShadow: isActive
                  ? '0 16px 40px rgba(113, 103, 245, 0.18)'
                  : '0 10px 28px rgba(32, 32, 51, 0.06)',
                opacity: p,
                transform: `translateY(${(1 - p) * 26}px) scale(${isActive ? 1.02 : 1})`,
              }}
            >
              <div
                style={{
                  minWidth: 78,
                  height: 60,
                  borderRadius: 18,
                  backgroundColor: isActive
                    ? EDITORIAL_THEME.colors.accent
                    : EDITORIAL_THEME.colors.tint,
                  color: isActive ? EDITORIAL_THEME.colors.white : EDITORIAL_THEME.colors.accentDeep,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 28,
                  fontWeight: 800,
                }}
              >
                0{idx + 1}
              </div>
              <div
                style={{
                  fontSize: EDITORIAL_THEME.type.body + 2,
                  fontWeight: 700,
                  lineHeight: 1.28,
                  color: EDITORIAL_THEME.colors.ink,
                }}
              >
                {step}
              </div>
            </div>

            {!isLast ? (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 14,
                  height: 46,
                  opacity: arrowDraw,
                }}
              >
                <svg width="44" height="46" viewBox="0 0 44 52" fill="none">
                  <line
                    x1="22"
                    y1="2"
                    x2="22"
                    y2="40"
                    stroke={EDITORIAL_THEME.colors.accent}
                    strokeWidth="5"
                    strokeLinecap="round"
                    strokeDasharray="40"
                    strokeDashoffset={40 * (1 - arrowDraw)}
                  />
                  <path
                    d="M12 31 L22 43 L32 31"
                    stroke={EDITORIAL_THEME.colors.accent}
                    strokeWidth="5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {arrowDraw < 0.9 ? (
                    <circle
                      cx="22"
                      cy={6 + arrowDraw * 30}
                      r="5"
                      fill={EDITORIAL_THEME.colors.accentDeep}
                    />
                  ) : null}
                </svg>
                {edgeLabel ? (
                  <span
                    style={{
                      padding: '6px 16px',
                      borderRadius: 999,
                      backgroundColor: EDITORIAL_THEME.colors.tint,
                      color: EDITORIAL_THEME.colors.accentDeep,
                      fontSize: EDITORIAL_THEME.type.kicker - 2,
                      fontWeight: 700,
                    }}
                  >
                    {edgeLabel}
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
