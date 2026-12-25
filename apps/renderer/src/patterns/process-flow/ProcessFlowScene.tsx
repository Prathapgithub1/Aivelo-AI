import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { EDITORIAL_THEME } from '../../theme.js';
import { extractPhrases, truncateAtWord } from '../content.js';
import type { SceneVisualProps } from '../title-hook/TitleHookScene.js';

export function ProcessFlowScene({
  heading,
  description,
  narration,
  animationCues,
  durationInFrames,
}: SceneVisualProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const extracted = extractPhrases([description, ...animationCues, narration], 4, 44);
  const steps = extracted.length >= 2 ? extracted : ['Start input', 'Transform step', 'Final result'];
  const stepGap = Math.max(10, Math.floor((durationInFrames * 0.58) / Math.max(1, steps.length)));

  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 20 }}>
      <h2
        style={{
          margin: '0 0 18px 0',
          fontSize: EDITORIAL_THEME.type.headline - 8,
          fontWeight: 800,
          lineHeight: 1.18,
          color: EDITORIAL_THEME.colors.ink,
          textAlign: 'center',
        }}
      >
        {truncateAtWord(heading, 52)}
      </h2>

      {steps.map((step, idx) => {
        const delay = 6 + idx * stepGap;
        const p = spring({ frame: Math.max(0, frame - delay), fps, config: { damping: 16, stiffness: 120 } });
        const isLast = idx === steps.length - 1;
        const arrowOpacity = interpolate(frame, [delay + 6, delay + 18], [0, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        });

        return (
          <div key={`${step}-${idx}`} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            <div
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                gap: 28,
                padding: '30px 36px',
                borderRadius: EDITORIAL_THEME.spacing.cardRadius,
                border: isLast
                  ? `3px solid ${EDITORIAL_THEME.colors.accent}`
                  : `2px solid ${EDITORIAL_THEME.colors.border}`,
                background: isLast
                  ? `linear-gradient(135deg, ${EDITORIAL_THEME.colors.tint} 0%, ${EDITORIAL_THEME.colors.surface} 100%)`
                  : EDITORIAL_THEME.colors.surface,
                boxShadow: '0 12px 32px rgba(32, 32, 51, 0.06)',
                opacity: p,
                transform: `translateY(${(1 - p) * 28}px)`,
              }}
            >
              <div
                style={{
                  minWidth: 84,
                  height: 64,
                  borderRadius: 18,
                  backgroundColor: isLast ? EDITORIAL_THEME.colors.accent : EDITORIAL_THEME.colors.tint,
                  color: isLast ? EDITORIAL_THEME.colors.white : EDITORIAL_THEME.colors.accentDeep,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 30,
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
                  marginTop: 10,
                  fontSize: 38,
                  fontWeight: 800,
                  color: EDITORIAL_THEME.colors.accent,
                  opacity: arrowOpacity,
                  lineHeight: 1,
                }}
              >
                ↓
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
