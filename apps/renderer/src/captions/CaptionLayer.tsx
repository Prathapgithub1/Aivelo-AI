import type { CaptionCueDto } from '@aivelo/shared';
import { interpolate, useCurrentFrame, useVideoConfig } from 'remotion';
import { EDITORIAL_THEME } from '../theme.js';

interface CaptionLayerProps {
  text?: string;
  captions?: CaptionCueDto[];
}

export interface ActiveCaptionSelection {
  cue: CaptionCueDto;
  effectiveEndSeconds: number;
}

/**
 * Selects the active caption cue for a given playback time without letting
 * trailing hold padding delay an immediately following cue.
 */
export function selectActiveCaption(
  captions: CaptionCueDto[],
  currentSeconds: number,
  maxHoldPaddingSeconds = 0.08,
): ActiveCaptionSelection | null {
  for (let i = 0; i < captions.length; i += 1) {
    const cue = captions[i]!;
    const nextCue = captions[i + 1];
    const effectiveEndSeconds = nextCue
      ? Math.min(cue.endSeconds + maxHoldPaddingSeconds, nextCue.startSeconds)
      : cue.endSeconds + maxHoldPaddingSeconds;

    if (currentSeconds >= cue.startSeconds && currentSeconds < effectiveEndSeconds) {
      return { cue, effectiveEndSeconds };
    }
  }
  return null;
}

export function CaptionLayer({ text, captions }: CaptionLayerProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const currentSeconds = frame / fps;

  let lines: string[] = [];
  let opacity = 1;

  if (captions && captions.length > 0) {
    const selected = selectActiveCaption(captions, currentSeconds);
    if (!selected) {
      return null;
    }
    const { cue: active, effectiveEndSeconds } = selected;
    lines = active.lines.slice(0, 2);
    const localIn = currentSeconds - active.startSeconds;
    const localOut = effectiveEndSeconds - currentSeconds;
    const fadeIn = interpolate(localIn, [0, 0.08], [0, 1], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    });
    const fadeOut = interpolate(localOut, [0, 0.08], [0, 1], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    });
    opacity = Math.min(fadeIn, fadeOut);
  } else if (text?.trim()) {
    lines = [text.trim()];
  } else {
    return null;
  }

  return (
    <div
      style={{
        position: 'absolute',
        bottom: EDITORIAL_THEME.spacing.captionBottom,
        left: EDITORIAL_THEME.spacing.safeHorizontal,
        right: EDITORIAL_THEME.spacing.safeHorizontal,
        display: 'flex',
        justifyContent: 'center',
        pointerEvents: 'none',
        opacity,
      }}
    >
      <div
        style={{
          maxWidth: '100%',
          backgroundColor: EDITORIAL_THEME.colors.captionBg,
          color: EDITORIAL_THEME.colors.captionText,
          padding: '20px 36px',
          borderRadius: 24,
          textAlign: 'center',
          fontFamily: EDITORIAL_THEME.fonts.sans,
          fontSize: EDITORIAL_THEME.type.caption,
          fontWeight: 700,
          lineHeight: 1.32,
          boxShadow: '0 14px 36px rgba(10, 10, 24, 0.28)',
        }}
      >
        {lines.map((line, idx) => (
          <div key={`${idx}-${line}`}>{line}</div>
        ))}
      </div>
    </div>
  );
}
