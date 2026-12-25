import { spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { EDITORIAL_THEME } from '../../theme.js';
import { extractComparison, truncateAtWord } from '../content.js';
import type { SceneVisualProps } from '../title-hook/TitleHookScene.js';

export function ComparisonScene({
  heading,
  description,
  narration,
  animationCues,
  parameters = {},
}: SceneVisualProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const cmp = extractComparison(heading, description, narration, animationCues, parameters);
  const leftP = spring({ frame, fps, config: { damping: 16, stiffness: 120 } });
  const vsP = spring({ frame: Math.max(0, frame - 8), fps, config: { damping: 12, stiffness: 140 } });
  const rightP = spring({ frame: Math.max(0, frame - 14), fps, config: { damping: 16, stiffness: 120 } });

  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 28 }}>
      <h2
        style={{
          margin: '0 0 8px 0',
          fontSize: EDITORIAL_THEME.type.headline - 10,
          fontWeight: 800,
          lineHeight: 1.18,
          color: EDITORIAL_THEME.colors.ink,
          textAlign: 'center',
        }}
      >
        {truncateAtWord(heading, 52)}
      </h2>

      {/* Option A */}
      <div
        style={{
          borderRadius: EDITORIAL_THEME.spacing.cardRadius,
          border: `3px dashed ${EDITORIAL_THEME.colors.borderAccent}`,
          backgroundColor: EDITORIAL_THEME.colors.surfaceSoft,
          padding: '40px 44px',
          opacity: leftP,
          transform: `translateX(${(1 - leftP) * -40}px)`,
        }}
      >
        <span
          style={{
            display: 'inline-block',
            padding: '8px 20px',
            borderRadius: 12,
            backgroundColor: EDITORIAL_THEME.colors.surface,
            border: `2px solid ${EDITORIAL_THEME.colors.border}`,
            fontSize: EDITORIAL_THEME.type.kicker,
            fontWeight: 800,
            color: EDITORIAL_THEME.colors.muted,
            textTransform: 'uppercase',
            letterSpacing: '0.06em',
          }}
        >
          Option A
        </span>
        <div
          style={{
            marginTop: 18,
            fontSize: EDITORIAL_THEME.type.cardTitle + 4,
            fontWeight: 800,
            color: EDITORIAL_THEME.colors.ink,
            lineHeight: 1.2,
          }}
        >
          {cmp.leftTitle}
        </div>
        <p
          style={{
            marginTop: 14,
            marginBottom: 0,
            fontSize: EDITORIAL_THEME.type.body,
            lineHeight: 1.38,
            color: EDITORIAL_THEME.colors.muted,
          }}
        >
          {cmp.leftNote}
        </p>
      </div>

      {/* VS Badge */}
      <div style={{ display: 'flex', justifyContent: 'center', margin: '-12px 0' }}>
        <div
          style={{
            width: 84,
            height: 84,
            borderRadius: '50%',
            backgroundColor: EDITORIAL_THEME.colors.accent,
            color: EDITORIAL_THEME.colors.white,
            fontSize: 30,
            fontWeight: 900,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 12px 30px rgba(113, 103, 245, 0.35)',
            transform: `scale(${vsP})`,
          }}
        >
          VS
        </div>
      </div>

      {/* Option B */}
      <div
        style={{
          borderRadius: EDITORIAL_THEME.spacing.cardRadius,
          border: `3px solid ${EDITORIAL_THEME.colors.accent}`,
          background: `linear-gradient(155deg, ${EDITORIAL_THEME.colors.tint} 0%, ${EDITORIAL_THEME.colors.surface} 100%)`,
          padding: '40px 44px',
          boxShadow: '0 18px 46px rgba(113, 103, 245, 0.14)',
          opacity: rightP,
          transform: `translateX(${(1 - rightP) * 40}px)`,
        }}
      >
        <span
          style={{
            display: 'inline-block',
            padding: '8px 20px',
            borderRadius: 12,
            backgroundColor: EDITORIAL_THEME.colors.accent,
            fontSize: EDITORIAL_THEME.type.kicker,
            fontWeight: 800,
            color: EDITORIAL_THEME.colors.white,
            textTransform: 'uppercase',
            letterSpacing: '0.06em',
          }}
        >
          Option B
        </span>
        <div
          style={{
            marginTop: 18,
            fontSize: EDITORIAL_THEME.type.cardTitle + 4,
            fontWeight: 800,
            color: EDITORIAL_THEME.colors.ink,
            lineHeight: 1.2,
          }}
        >
          {cmp.rightTitle}
        </div>
        <p
          style={{
            marginTop: 14,
            marginBottom: 0,
            fontSize: EDITORIAL_THEME.type.body,
            lineHeight: 1.38,
            color: EDITORIAL_THEME.colors.inkSoft,
          }}
        >
          {cmp.rightNote}
        </p>
      </div>
    </div>
  );
}
