import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { EDITORIAL_THEME } from '../../theme.js';
import { extractPhrases, truncateAtWord } from '../content.js';
import type { SceneVisualProps } from '../title-hook/TitleHookScene.js';

export function LabeledDiagramScene({
  heading,
  description,
  narration,
  animationCues,
  durationInFrames,
}: SceneVisualProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const extracted = extractPhrases([description, ...animationCues, narration], 4, 48);
  const items = extracted.length >= 2 ? extracted : ['Core Component', 'How It Connects', 'Key Outcome'];

  const coreSpring = spring({ frame, fps, config: { damping: 18, stiffness: 120 } });
  const stepGap = Math.max(10, Math.floor((durationInFrames * 0.55) / Math.max(1, items.length)));

  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 36 }}>
      <div
        style={{
          borderRadius: EDITORIAL_THEME.spacing.cardRadius,
          border: `3px solid ${EDITORIAL_THEME.colors.accent}`,
          background: `linear-gradient(155deg, ${EDITORIAL_THEME.colors.tint} 0%, ${EDITORIAL_THEME.colors.surface} 100%)`,
          padding: '44px 48px',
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
          Core Concept
        </div>
        <div
          style={{
            marginTop: 12,
            fontSize: EDITORIAL_THEME.type.headline - 10,
            fontWeight: 800,
            lineHeight: 1.2,
            color: EDITORIAL_THEME.colors.ink,
          }}
        >
          {truncateAtWord(heading, 56)}
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 22, paddingLeft: 28, position: 'relative' }}>
        <div
          style={{
            position: 'absolute',
            left: 60,
            top: 0,
            bottom: 24,
            width: 6,
            borderRadius: 99,
            background: `linear-gradient(180deg, ${EDITORIAL_THEME.colors.accent}, ${EDITORIAL_THEME.colors.border})`,
            transformOrigin: 'top',
            transform: `scaleY(${interpolate(frame, [6, 36], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })})`,
          }}
        />
        {items.map((item, idx) => {
          const delay = 10 + idx * stepGap;
          const p = spring({ frame: Math.max(0, frame - delay), fps, config: { damping: 16, stiffness: 120 } });
          return (
            <div
              key={`${item}-${idx}`}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 24,
                padding: '28px 34px',
                borderRadius: 26,
                backgroundColor: EDITORIAL_THEME.colors.surface,
                border: `2px solid ${EDITORIAL_THEME.colors.border}`,
                boxShadow: '0 10px 28px rgba(32, 32, 51, 0.06)',
                opacity: p,
                transform: `translateX(${(1 - p) * 32}px)`,
                position: 'relative',
              }}
            >
              <div
                style={{
                  width: 64,
                  height: 64,
                  borderRadius: '50%',
                  backgroundColor: EDITORIAL_THEME.colors.tint,
                  border: `3px solid ${EDITORIAL_THEME.colors.accent}`,
                  color: EDITORIAL_THEME.colors.accentDeep,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 30,
                  fontWeight: 800,
                  flexShrink: 0,
                }}
              >
                {idx + 1}
              </div>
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
          );
        })}
      </div>
    </div>
  );
}
