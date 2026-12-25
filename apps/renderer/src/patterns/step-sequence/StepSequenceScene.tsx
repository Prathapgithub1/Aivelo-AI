import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { EDITORIAL_THEME } from '../../theme.js';
import { extractPhrases, truncateAtWord } from '../content.js';
import type { SceneVisualProps } from '../title-hook/TitleHookScene.js';

export function StepSequenceScene({
  heading,
  description,
  narration,
  animationCues,
  durationInFrames,
}: SceneVisualProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const extracted = extractPhrases([description, ...animationCues, narration], 4, 58);
  const steps =
    extracted.length >= 2
      ? extracted
      : ['Identify the core problem', 'Break it into clear steps', 'Verify the result'];
  const stepGap = Math.max(10, Math.floor((durationInFrames * 0.58) / Math.max(1, steps.length)));

  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 36 }}>
      <h2
        style={{
          margin: 0,
          fontSize: EDITORIAL_THEME.type.headline - 8,
          fontWeight: 800,
          lineHeight: 1.18,
          color: EDITORIAL_THEME.colors.ink,
          textAlign: 'center',
        }}
      >
        {truncateAtWord(heading, 52)}
      </h2>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 26, position: 'relative' }}>
        <div
          style={{
            position: 'absolute',
            left: 38,
            top: 32,
            bottom: 32,
            width: 6,
            borderRadius: 99,
            backgroundColor: EDITORIAL_THEME.colors.border,
            transformOrigin: 'top',
            transform: `scaleY(${interpolate(frame, [4, Math.max(24, durationInFrames * 0.6)], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })})`,
          }}
        />
        {steps.map((step, idx) => {
          const delay = 6 + idx * stepGap;
          const p = spring({ frame: Math.max(0, frame - delay), fps, config: { damping: 16, stiffness: 120 } });
          const isLast = idx === steps.length - 1;
          return (
            <div
              key={`${step}-${idx}`}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 28,
                position: 'relative',
                opacity: p,
                transform: `translateY(${(1 - p) * 26}px)`,
              }}
            >
              <div
                style={{
                  width: 82,
                  height: 82,
                  borderRadius: '50%',
                  backgroundColor: isLast ? EDITORIAL_THEME.colors.accent : EDITORIAL_THEME.colors.tint,
                  color: isLast ? EDITORIAL_THEME.colors.white : EDITORIAL_THEME.colors.accentDeep,
                  border: `3px solid ${EDITORIAL_THEME.colors.accent}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 34,
                  fontWeight: 800,
                  flexShrink: 0,
                }}
              >
                {idx + 1}
              </div>
              <div
                style={{
                  flex: 1,
                  borderRadius: 28,
                  padding: '30px 36px',
                  backgroundColor: EDITORIAL_THEME.colors.surface,
                  border: `2px solid ${isLast ? EDITORIAL_THEME.colors.accent : EDITORIAL_THEME.colors.border}`,
                  fontSize: EDITORIAL_THEME.type.body + 2,
                  fontWeight: 700,
                  lineHeight: 1.32,
                  color: EDITORIAL_THEME.colors.ink,
                  boxShadow: '0 10px 26px rgba(32, 32, 51, 0.05)',
                }}
              >
                {step}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
