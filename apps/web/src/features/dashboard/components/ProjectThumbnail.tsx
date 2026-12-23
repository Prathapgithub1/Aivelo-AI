import type { ThumbnailVariant } from '@/features/dashboard/data/sampleProjects';

interface ProjectThumbnailProps {
  variant: ThumbnailVariant;
}

export function ProjectThumbnail({ variant }: ProjectThumbnailProps) {
  switch (variant) {
    case 'brain':
      return (
        <svg viewBox="0 0 320 180" className="h-full w-full" aria-hidden="true">
          <defs>
            <radialGradient id="bg-brain" cx="50%" cy="50%" r="70%">
              <stop offset="0%" stopColor="#1E2044" />
              <stop offset="100%" stopColor="#0E1025" />
            </radialGradient>
          </defs>
          <rect width="320" height="180" fill="url(#bg-brain)" />
          <circle cx="160" cy="90" r="46" fill="none" stroke="#8C84FF" strokeOpacity="0.35" strokeWidth="1.2" />
          <circle cx="160" cy="90" r="30" fill="none" stroke="#C4C0FF" strokeOpacity="0.55" strokeWidth="1.4" />
          <ellipse cx="160" cy="90" rx="14" ry="30" fill="none" stroke="#7167F5" strokeOpacity="0.7" strokeWidth="1.3" />
          <circle cx="160" cy="60" r="3" fill="#FFFFFF" />
          <circle cx="190" cy="90" r="2.5" fill="#A5B4FC" />
          <circle cx="160" cy="120" r="3" fill="#C4C0FF" />
          <circle cx="130" cy="90" r="2.5" fill="#7167F5" />
        </svg>
      );
    case 'black-hole':
      return (
        <svg viewBox="0 0 320 180" className="h-full w-full" aria-hidden="true">
          <defs>
            <radialGradient id="bg-bh" cx="50%" cy="50%" r="70%">
              <stop offset="0%" stopColor="#1A183B" />
              <stop offset="100%" stopColor="#0C0C1D" />
            </radialGradient>
          </defs>
          <rect width="320" height="180" fill="url(#bg-bh)" />
          <ellipse cx="160" cy="92" rx="88" ry="18" fill="none" stroke="#F59E0B" strokeOpacity="0.55" strokeWidth="1.6" />
          <ellipse cx="160" cy="92" rx="68" ry="13" fill="none" stroke="#C4C0FF" strokeOpacity="0.6" strokeWidth="1.4" />
          <circle cx="160" cy="90" r="24" fill="#05050D" stroke="#A5B4FC" strokeOpacity="0.8" strokeWidth="1.6" />
          <path d="M98 92 Q160 52 222 92" fill="none" stroke="#FBBF24" strokeOpacity="0.45" strokeWidth="1.4" />
        </svg>
      );
    case 'internet':
      return (
        <svg viewBox="0 0 320 180" className="h-full w-full" aria-hidden="true">
          <defs>
            <radialGradient id="bg-net" cx="50%" cy="45%" r="70%">
              <stop offset="0%" stopColor="#18264A" />
              <stop offset="100%" stopColor="#0B1124" />
            </radialGradient>
          </defs>
          <rect width="320" height="180" fill="url(#bg-net)" />
          <ellipse cx="160" cy="108" rx="66" ry="20" fill="none" stroke="#60A5FA" strokeOpacity="0.5" strokeWidth="1.2" />
          <ellipse cx="160" cy="108" rx="40" ry="12" fill="none" stroke="#38BDF8" strokeOpacity="0.65" strokeWidth="1.2" />
          <path d="M110 106 L160 66 L210 106" fill="none" stroke="#818CF8" strokeOpacity="0.7" strokeWidth="1.3" />
          <circle cx="160" cy="66" r="3.5" fill="#E0E7FF" />
          <circle cx="110" cy="106" r="3" fill="#38BDF8" />
          <circle cx="210" cy="106" r="3" fill="#38BDF8" />
          <circle cx="160" cy="128" r="2.5" fill="#7167F5" />
        </svg>
      );
    case 'electric-vehicle':
      return (
        <svg viewBox="0 0 320 180" className="h-full w-full" aria-hidden="true">
          <defs>
            <radialGradient id="bg-ev" cx="50%" cy="50%" r="70%">
              <stop offset="0%" stopColor="#2B2118" />
              <stop offset="100%" stopColor="#14110E" />
            </radialGradient>
          </defs>
          <rect width="320" height="180" fill="url(#bg-ev)" />
          <line x1="92" y1="90" x2="228" y2="90" stroke="#F59E0B" strokeOpacity="0.45" strokeWidth="1.5" />
          <rect x="114" y="72" width="18" height="36" rx="3" fill="#3B3126" stroke="#F59E0B" strokeOpacity="0.5" />
          <rect x="139" y="72" width="18" height="36" rx="3" fill="#6F5B42" stroke="#FBBF24" strokeOpacity="0.55" />
          <rect x="164" y="72" width="18" height="36" rx="3" fill="#B59164" stroke="#FCD34D" strokeOpacity="0.6" />
          <rect x="189" y="72" width="18" height="36" rx="3" fill="#E5BA88" stroke="#FDE68A" strokeOpacity="0.7" />
          <circle cx="92" cy="90" r="3" fill="#FBBF24" />
          <circle cx="228" cy="90" r="3" fill="#FBBF24" />
        </svg>
      );
    case 'crispr':
      return (
        <svg viewBox="0 0 320 180" className="h-full w-full" aria-hidden="true">
          <defs>
            <radialGradient id="bg-dna" cx="50%" cy="50%" r="70%">
              <stop offset="0%" stopColor="#1B1F42" />
              <stop offset="100%" stopColor="#0D0F24" />
            </radialGradient>
          </defs>
          <rect width="320" height="180" fill="url(#bg-dna)" />
          <path d="M90 66 Q125 114 160 90 T230 114" fill="none" stroke="#818CF8" strokeWidth="2" strokeOpacity="0.8" />
          <path d="M90 114 Q125 66 160 90 T230 66" fill="none" stroke="#38BDF8" strokeWidth="2" strokeOpacity="0.65" />
          <line x1="125" y1="78" x2="125" y2="102" stroke="#C4C0FF" strokeOpacity="0.45" strokeWidth="1.2" />
          <line x1="195" y1="78" x2="195" y2="102" stroke="#C4C0FF" strokeOpacity="0.45" strokeWidth="1.2" />
          <circle cx="160" cy="90" r="4.5" fill="#F59E0B" />
        </svg>
      );
    case 'climate':
      return (
        <svg viewBox="0 0 320 180" className="h-full w-full" aria-hidden="true">
          <defs>
            <radialGradient id="bg-clim" cx="50%" cy="50%" r="70%">
              <stop offset="0%" stopColor="#152B2B" />
              <stop offset="100%" stopColor="#0A1718" />
            </radialGradient>
          </defs>
          <rect width="320" height="180" fill="url(#bg-clim)" />
          <line x1="78" y1="124" x2="242" y2="124" stroke="#6EE7B7" strokeOpacity="0.3" strokeWidth="1" />
          <path d="M84 64 L108 118 L138 78 L166 112 L202 70 L236 106" fill="none" stroke="#EF4444" strokeOpacity="0.7" strokeWidth="1.8" />
          <path d="M84 96 Q160 54 236 86" fill="none" stroke="#6EE7B7" strokeDasharray="4 4" strokeOpacity="0.7" strokeWidth="1.4" />
          <circle cx="166" cy="70" r="3" fill="#60A5FA" />
        </svg>
      );
  }
}
