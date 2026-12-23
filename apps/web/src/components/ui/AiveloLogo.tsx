export type AiveloLogoVariant = 'light' | 'app' | 'dark' | 'mono' | 'bare';

interface AiveloLogoProps {
  variant?: AiveloLogoVariant;
  size?: number;
  className?: string;
}

const VARIANT_COLORS: Record<
  AiveloLogoVariant,
  { bg: string | null; border?: string; primary: string; secondary: string }
> = {
  light: {
    bg: '#EEECFF',
    primary: '#6359F3',
    secondary: '#9A93FA',
  },
  app: {
    bg: '#161626',
    primary: '#FFFFFF',
    secondary: '#6E7085',
  },
  dark: {
    bg: '#2A2940',
    primary: '#C4C0FF',
    secondary: '#8F8BE0',
  },
  mono: {
    bg: '#FFFFFF',
    border: '#E4E3DD',
    primary: '#161626',
    secondary: '#161626',
  },
  bare: {
    bg: null,
    primary: '#6359F3',
    secondary: '#9A93FA',
  },
};

export function AiveloLogo({ variant = 'light', size = 32, className }: AiveloLogoProps) {
  const palette = VARIANT_COLORS[variant];

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className={className}
      role="img"
      aria-label="Aivelo"
    >
      {palette.bg ? (
        <rect
          x={palette.border ? 1 : 0}
          y={palette.border ? 1 : 0}
          width={palette.border ? 62 : 64}
          height={palette.border ? 62 : 64}
          rx="16"
          fill={palette.bg}
          stroke={palette.border}
          strokeWidth={palette.border ? 2 : 0}
        />
      ) : null}
      <g transform="translate(32 32) skewX(-18) translate(-32 -32)">
        <rect x="19.5" y="16" width="9" height="32" fill={palette.primary} />
        <rect x="35.5" y="16" width="9" height="12" fill={palette.secondary} />
        <rect x="35.5" y="34" width="9" height="14" fill={palette.primary} />
      </g>
    </svg>
  );
}
