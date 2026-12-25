import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { EDITORIAL_THEME } from '../../theme.js';
import { extractChartBars, truncateAtWord } from '../content.js';
import type { SceneVisualProps } from '../title-hook/TitleHookScene.js';

export function ChartScene({
  heading,
  description,
  narration,
  animationCues,
  parameters = {},
  durationInFrames,
}: SceneVisualProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const { bars, isIllustrative } = extractChartBars(
    heading,
    description,
    narration,
    animationCues,
    parameters,
  );
  const barGap = Math.max(6, Math.floor((durationInFrames * 0.4) / Math.max(1, bars.length)));

  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 32 }}>
      <div style={{ textAlign: 'center' }}>
        <h2
          style={{
            margin: 0,
            fontSize: EDITORIAL_THEME.type.headline - 8,
            fontWeight: 800,
            lineHeight: 1.18,
            color: EDITORIAL_THEME.colors.ink,
          }}
        >
          {truncateAtWord(heading, 50)}
        </h2>
        {isIllustrative ? (
          <div
            style={{
              display: 'inline-block',
              marginTop: 18,
              padding: '8px 22px',
              borderRadius: 999,
              backgroundColor: EDITORIAL_THEME.colors.tint,
              color: EDITORIAL_THEME.colors.accentDeep,
              fontSize: EDITORIAL_THEME.type.kicker,
              fontWeight: 700,
            }}
          >
            Relative visual scale
          </div>
        ) : null}
      </div>

      <div
        style={{
          borderRadius: EDITORIAL_THEME.spacing.cardRadius + 8,
          border: `2px solid ${EDITORIAL_THEME.colors.border}`,
          backgroundColor: EDITORIAL_THEME.colors.surface,
          padding: '56px 40px 44px 40px',
          boxShadow: '0 18px 48px rgba(32, 32, 51, 0.08)',
          position: 'relative',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'space-around',
            gap: 24,
            height: 620,
            borderBottom: `4px solid ${EDITORIAL_THEME.colors.border}`,
            paddingBottom: 8,
            position: 'relative',
          }}
        >
          {bars.map((bar, idx) => {
            const delay = 8 + idx * barGap;
            const grow = spring({
              frame: Math.max(0, frame - delay),
              fps,
              config: { damping: 16, stiffness: 100 },
            });
            const barHeight = Math.round((bar.heightPct / 100) * 510 * grow);
            const labelOpacity = interpolate(frame, [delay, delay + 12], [0, 1], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
            });

            return (
              <div
                key={`${bar.label}-${idx}`}
                style={{
                  flex: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'flex-end',
                  height: '100%',
                  gap: 14,
                }}
              >
                {bar.sublabel ? (
                  <div
                    style={{
                      fontSize: EDITORIAL_THEME.type.label - 2,
                      fontWeight: 700,
                      color: bar.highlight
                        ? EDITORIAL_THEME.colors.accentDeep
                        : EDITORIAL_THEME.colors.muted,
                      opacity: labelOpacity,
                    }}
                  >
                    {bar.sublabel}
                  </div>
                ) : null}
                <div
                  style={{
                    width: '100%',
                    maxWidth: 140,
                    height: Math.max(24, barHeight),
                    borderRadius: '20px 20px 6px 6px',
                    background: bar.highlight
                      ? `linear-gradient(180deg, ${EDITORIAL_THEME.colors.accentLight}, ${EDITORIAL_THEME.colors.accentDeep})`
                      : `linear-gradient(180deg, ${EDITORIAL_THEME.colors.tintStrong}, #C8C3FA)`,
                    boxShadow: bar.highlight ? '0 10px 30px rgba(86, 76, 226, 0.28)' : 'none',
                  }}
                />
              </div>
            );
          })}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-around', gap: 24, marginTop: 22 }}>
          {bars.map((bar, idx) => (
            <div
              key={`lbl-${bar.label}-${idx}`}
              style={{
                flex: 1,
                textAlign: 'center',
                fontSize: EDITORIAL_THEME.type.label,
                fontWeight: 800,
                color: bar.highlight ? EDITORIAL_THEME.colors.accentDeep : EDITORIAL_THEME.colors.ink,
                lineHeight: 1.2,
              }}
            >
              {bar.label}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
