import { VIDEO_SPECS } from '@aivelo/shared';

/**
 * Minimal Editorial visual design tokens for Aivelo 9:16 vertical videos.
 * Designed for high contrast and phone-screen readability with a dedicated
 * safe zone for captions at the bottom of the frame.
 */
export const EDITORIAL_THEME = {
  width: VIDEO_SPECS.WIDTH,
  height: VIDEO_SPECS.HEIGHT,
  fps: VIDEO_SPECS.FPS,
  colors: {
    canvas: '#F7F6F2',
    canvasDeep: '#EEECFA',
    surface: '#FFFFFF',
    surfaceSoft: '#FAF9FF',
    tint: '#EEECFF',
    tintStrong: '#E2DFFF',
    border: '#DFDCF5',
    borderAccent: '#A9A1FA',
    ink: '#202033',
    inkSoft: '#43435A',
    muted: '#66667A',
    accent: '#7167F5',
    accentDeep: '#564CE2',
    accentLight: '#8E86FF',
    white: '#FFFFFF',
    captionBg: 'rgba(20, 20, 38, 0.88)',
    captionText: '#FFFFFF',
    positive: '#10B981',
  },
  fonts: {
    sans: 'Inter, "Noto Sans Devanagari", "Noto Sans Telugu", system-ui, -apple-system, sans-serif',
  },
  spacing: {
    safeHorizontal: 72,
    safeTop: 140,
    safeBottom: 380,
    captionBottom: 170,
    cardRadius: 32,
    pillRadius: 999,
  },
  type: {
    kicker: 24,
    label: 28,
    body: 34,
    bodyLarge: 40,
    cardTitle: 44,
    headline: 68,
    hero: 76,
    caption: 40,
  },
} as const;
