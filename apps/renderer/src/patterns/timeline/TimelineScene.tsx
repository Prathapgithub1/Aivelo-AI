import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { EDITORIAL_THEME } from '../../theme.js';
import { extractPhrases, truncateAtWord } from '../content.js';
import type { SceneVisualProps } from '../title-hook/TitleHookScene.js';

export function TimelineScene({
  heading,
  description,
  narration,
  animationCues,
  durationInFrames,
}: SceneVisualProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const extracted = extractPhrases([description, ...animationCues, narration], 4, 46);
  const phases = extracted.length >= 2 ? extracted : ['Start', 'Build-up', 'Turning point', 'Outcome'];
  const stepGap = Math.max(10, Math.floor((durationInFrames * 0.58) / Math.max(1, phases.length)));
  const railScale = interpolate(frame, [4, Math.max(20, durationInFrames * 0.65)], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 32 }}>
      <h2
        style={{
          margin: 0,
          fontSize: EDITORIAL_THEME.type.headline - 10,
          fontWeight: 800,
          lineHeight: 1.18,
          color: EDITORIAL_THEME.colors.ink,
          textAlign: 'center',
        }}
      >
        {truncateAtWord(heading, 52)}
      </h2>

      <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: 34, paddingLeft: 16 }}>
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
          const p = spring({ frame: Math.max(0, frame - delay), fps, config: { damping: 16, stiffness: 120 } });
          const isLast = idx === phases.length - 1;
          return (
            <div
              key={`${phase}-${idx}`}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 30,
                position: 'relative',
                opacity: p,
                transform: `translateX(${(1 - p) * 28}px)`,
              }}
            >
              <div
                style={{
                  width: 80,
                  height: 80,
                  borderRadius: '50%',
                  backgroundColor: isLast ? EDITORIAL_THEME.colors.accent : EDITORIAL_THEME.colors.surface,
                  border: `6px solid ${EDITORIAL_THEME.colors.accent}`,
                  color: isLast ? EDITORIAL_THEME.colors.white : EDITORIAL_THEME.colors.accentDeep,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 32,
                  fontWeight: 800,
                  flexShrink: 0,
                  boxShadow: isLast ? '0 0 0 12px rgba(113, 103, 245, 0.2)' : 'none',
                }}
              >
                {idx + 1}
              </div>
              <div
                style={{
                  flex: 1,
                  borderRadius: 26,
                  padding: '28px 34px',
                  backgroundColor: EDITORIAL_THEME.colors.surface,
                  border: `2px solid ${isLast ? EDITORIAL_THEME.colors.accent : EDITORIAL_THEME.colors.border}`,
                  fontSize: EDITORIAL_THEME.type.body + 2,
                  fontWeight: 700,
                  lineHeight: 1.3,
                  color: EDITORIAL_THEME.colors.ink,
                }}
              >
                {phase}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
