import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { EDITORIAL_THEME } from '../../theme.js';
import { splitIntoSentences, truncateAtWord } from '../content.js';

export interface SceneVisualProps {
  heading: string;
  description: string;
  narration: string;
  animationCues: string[];
  parameters?: Record<string, string | number | boolean>;
  durationInFrames: number;
}

export function TitleHookScene({ heading, description, narration }: SceneVisualProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const cardProgress = spring({ frame, fps, config: { damping: 18, stiffness: 120 } });
  const subOpacity = interpolate(frame, [10, 28], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const subY = interpolate(frame, [10, 28], [24, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const sentences = splitIntoSentences(narration);
  const hookSubtitle = truncateAtWord(
    sentences[0] || description || 'Watch this quick visual breakdown.',
    130,
  );

  return (
    <div
      style={{
        width: '100%',
        padding: '72px 56px',
        borderRadius: EDITORIAL_THEME.spacing.cardRadius + 12,
        background: `linear-gradient(155deg, ${EDITORIAL_THEME.colors.tint} 0%, ${EDITORIAL_THEME.colors.surface} 52%, ${EDITORIAL_THEME.colors.tint} 100%)`,
        border: `2px solid ${EDITORIAL_THEME.colors.border}`,
        boxShadow: '0 24px 64px rgba(86, 76, 226, 0.12)',
        textAlign: 'center',
        transform: `translateY(${(1 - cardProgress) * 40}px) scale(${0.95 + cardProgress * 0.05})`,
        opacity: cardProgress,
      }}
    >
      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 12,
          padding: '12px 26px',
          borderRadius: EDITORIAL_THEME.spacing.pillRadius,
          backgroundColor: EDITORIAL_THEME.colors.surface,
          border: `2px solid ${EDITORIAL_THEME.colors.border}`,
          color: EDITORIAL_THEME.colors.accentDeep,
          fontSize: EDITORIAL_THEME.type.kicker,
          fontWeight: 800,
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
        }}
      >
        <span
          style={{
            width: 12,
            height: 12,
            borderRadius: '50%',
            backgroundColor: EDITORIAL_THEME.colors.accent,
          }}
        />
        Opening Hook
      </div>

      <h1
        style={{
          marginTop: 40,
          marginBottom: 0,
          fontSize: EDITORIAL_THEME.type.hero,
          lineHeight: 1.15,
          fontWeight: 800,
          color: EDITORIAL_THEME.colors.ink,
          letterSpacing: '-0.025em',
        }}
      >
        {heading}
      </h1>

      <div
        style={{
          width: 120,
          height: 8,
          borderRadius: 999,
          background: `linear-gradient(90deg, ${EDITORIAL_THEME.colors.accentDeep}, ${EDITORIAL_THEME.colors.accentLight})`,
          margin: '40px auto',
          transform: `scaleX(${cardProgress})`,
        }}
      />

      <p
        style={{
          margin: 0,
          fontSize: EDITORIAL_THEME.type.bodyLarge,
          lineHeight: 1.4,
          color: EDITORIAL_THEME.colors.inkSoft,
          opacity: subOpacity,
          transform: `translateY(${subY}px)`,
        }}
      >
        {hookSubtitle}
      </p>
    </div>
  );
}
