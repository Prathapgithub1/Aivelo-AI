import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import {
  WhiteboardUnderline,
  type RelativeCaptionCue,
} from '../../components/MotionPrimitives.js';
import { EDITORIAL_THEME } from '../../theme.js';
import { splitIntoSentences, truncateAtWord } from '../content.js';

export interface SceneVisualProps {
  heading: string;
  description: string;
  narration: string;
  animationCues: string[];
  parameters?: Record<string, string | number | boolean>;
  durationInFrames: number;
  captions?: RelativeCaptionCue[];
  illustrationDataUri?: string | null;
}

export function TitleHookScene({
  heading,
  description,
  narration,
  illustrationDataUri,
}: SceneVisualProps) {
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

  if (illustrationDataUri) {
    const words = heading.trim().split(/\s+/);
    const accentWord = words.length > 1 ? words.pop()! : '';
    const leadingWords = words.join(' ');

    return (
      <div
        style={{
          width: '100%',
          textAlign: 'center',
          padding: '28px 16px',
          transform: `translateY(${(1 - cardProgress) * 32}px) scale(${0.95 + cardProgress * 0.05})`,
          opacity: cardProgress,
        }}
      >
        <h1
          style={{
            margin: 0,
            fontSize: EDITORIAL_THEME.type.hero + 10,
            lineHeight: 1.08,
            fontWeight: 900,
            letterSpacing: '-0.03em',
            color: EDITORIAL_THEME.colors.white,
            textShadow: '0 8px 28px rgba(0, 0, 0, 0.58)',
          }}
        >
          {leadingWords ? <span>{leadingWords} </span> : null}
          {accentWord ? (
            <span
              style={{
                display: 'block',
                fontSize: EDITORIAL_THEME.type.hero + 26,
                color: '#FFD13B',
                marginTop: 6,
                textShadow: '0 10px 32px rgba(0, 0, 0, 0.65)',
              }}
            >
              {accentWord}
            </span>
          ) : null}
        </h1>

        <WhiteboardUnderline frame={frame} delay={8} width={320} color="#F97316" />

        <div
          style={{
            marginTop: 32,
            display: 'inline-block',
            padding: '16px 28px',
            borderRadius: 24,
            backgroundColor: 'rgba(15, 18, 28, 0.52)',
            border: '1.5px solid rgba(255, 255, 255, 0.18)',
            opacity: subOpacity,
            transform: `translateY(${subY}px)`,
          }}
        >
          <p
            style={{
              margin: 0,
              fontSize: EDITORIAL_THEME.type.bodyLarge - 2,
              lineHeight: 1.38,
              fontWeight: 600,
              color: 'rgba(255, 255, 255, 0.94)',
            }}
          >
            {hookSubtitle}
          </p>
        </div>
      </div>
    );
  }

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

      <WhiteboardUnderline frame={frame} delay={8} width={220} />

      <div style={{ height: 24 }} />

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
