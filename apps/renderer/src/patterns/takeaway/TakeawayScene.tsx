import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { WhiteboardUnderline } from '../../components/MotionPrimitives.js';
import { EDITORIAL_THEME } from '../../theme.js';
import { extractPhrases, splitIntoSentences, truncateAtWord } from '../content.js';
import type { SceneVisualProps } from '../title-hook/TitleHookScene.js';

export function TakeawayScene({ heading, description, narration, animationCues }: SceneVisualProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const cardSpring = spring({ frame, fps, config: { damping: 16, stiffness: 110 } });
  const sentences = splitIntoSentences(narration);
  const takeawayLine =
    sentences[sentences.length - 1] || description || 'Keep this core idea in mind.';
  const highlights = extractPhrases([description, ...animationCues], 3, 36);

  return (
    <div
      style={{
        width: '100%',
        borderRadius: EDITORIAL_THEME.spacing.cardRadius + 14,
        background: `linear-gradient(155deg, ${EDITORIAL_THEME.colors.accentDeep} 0%, ${EDITORIAL_THEME.colors.accent} 58%, ${EDITORIAL_THEME.colors.accentLight} 100%)`,
        padding: '76px 56px',
        color: EDITORIAL_THEME.colors.white,
        boxShadow: '0 28px 72px rgba(86, 76, 226, 0.34)',
        transform: `scale(${0.93 + cardSpring * 0.07})`,
        opacity: cardSpring,
      }}
    >
      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 12,
          padding: '12px 26px',
          borderRadius: 999,
          backgroundColor: 'rgba(255, 255, 255, 0.18)',
          fontSize: EDITORIAL_THEME.type.kicker,
          fontWeight: 800,
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
        }}
      >
        Key Takeaway
      </div>

      <h2
        style={{
          marginTop: 32,
          marginBottom: 0,
          fontSize: EDITORIAL_THEME.type.cardTitle,
          fontWeight: 800,
          lineHeight: 1.2,
          opacity: 0.92,
        }}
      >
        {truncateAtWord(heading, 46)}
      </h2>

      <p
        style={{
          marginTop: 34,
          marginBottom: 0,
          fontSize: EDITORIAL_THEME.type.headline - 10,
          fontWeight: 800,
          lineHeight: 1.28,
        }}
      >
        &ldquo;{truncateAtWord(takeawayLine, 160)}&rdquo;
      </p>

      <WhiteboardUnderline frame={frame} delay={12} width={220} color="rgba(255, 255, 255, 0.72)" />

      {highlights.length > 0 ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, marginTop: 44 }}>
          {highlights.map((chip, idx) => {
            const chipOpacity = interpolate(frame, [16 + idx * 8, 28 + idx * 8], [0, 1], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
            });
            return (
              <span
                key={`${chip}-${idx}`}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '14px 26px',
                  borderRadius: 999,
                  backgroundColor: 'rgba(255, 255, 255, 0.2)',
                  fontSize: EDITORIAL_THEME.type.label - 2,
                  fontWeight: 700,
                  opacity: chipOpacity,
                }}
              >
                ✓ {chip}
              </span>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
