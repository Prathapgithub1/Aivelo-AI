import { useId } from 'react';
import type { ThumbnailVariant } from '@/features/dashboard/data/sampleProjects';

export type TopicVisualCategory =
  | 'algorithms'
  | 'science'
  | 'space'
  | 'technology'
  | 'philosophy'
  | 'energy'
  | 'general';

interface ProjectThumbnailProps {
  variant?: ThumbnailVariant;
  title?: string;
  topic?: string;
  thumbnailUrl?: string | null;
}

export function resolveTopicCategory(text: string): TopicVisualCategory {
  const normalized = text.toLowerCase();
  if (
    /\b(dsa|algorithm|complexity|time|space|binary|array|tree|graph|sort|search|code|programming|python|java|javascript|react|node|recursion)\b/.test(
      normalized,
    ) ||
    /(कोड|एल्गोरिथ्म|కోడ్|అల్గోరిథం)/.test(normalized)
  ) {
    return 'algorithms';
  }
  if (
    /\b(brain|memory|neuron|dna|crispr|gene|biology|cell|human|anatomy|medical)\b/.test(normalized) ||
    /(दिमाग|विज्ञान|మెదడు|సైన్స్)/.test(normalized)
  ) {
    return 'science';
  }
  if (
    /\b(black hole|space|orbit|planet|star|galaxy|cosmos|physics|quantum|gravity)\b/.test(normalized) ||
    /(अंतरिक्ष|అంతరిక్షం|గ్రహం)/.test(normalized)
  ) {
    return 'space';
  }
  if (
    /\b(internet|network|cloud|api|server|database|ai|llm|machine learning|system|architecture)\b/.test(normalized) ||
    /(इंटरनेट|సర్వర్|ఇంటర్నెట్)/.test(normalized)
  ) {
    return 'technology';
  }
  if (
    /\b(god|faith|spiritual|philosophy|soul|karma|meditation|dharma|history|culture|ethics|meaning)\b/.test(normalized) ||
    /(दर्शन|इतिहास|చరిత్ర|ధర్మం)/.test(normalized)
  ) {
    return 'philosophy';
  }
  if (
    /\b(climate|energy|electric|ev|battery|solar|math|finance|business|economy|chart)\b/.test(normalized) ||
    /(ऊर्जा|गणित|శక్తి|గణితం)/.test(normalized)
  ) {
    return 'energy';
  }
  return 'general';
}

function TopicSvgArtwork({ category }: { category: TopicVisualCategory }) {
  const uid = useId().replace(/:/g, '');
  const gradId = `bg-${category}-${uid}`;
  switch (category) {
    case 'algorithms':
      return (
        <svg viewBox="0 0 320 180" className="h-full w-full" aria-hidden="true">
          <defs>
            <radialGradient id={gradId} cx="50%" cy="45%" r="75%">
              <stop offset="0%" stopColor="#1D1F46" />
              <stop offset="100%" stopColor="#0D0F24" />
            </radialGradient>
          </defs>
          <rect width="320" height="180" fill={`url(#${gradId})`} />
          {/* Array / Tree nodes + O(log n) curve */}
          <path d="M58 128 Q140 120 262 52" fill="none" stroke="#8E86FF" strokeOpacity="0.65" strokeWidth="2.2" />
          <path d="M58 128 L256 68" fill="none" stroke="#38BDF8" strokeOpacity="0.45" strokeDasharray="4 4" strokeWidth="1.6" />
          <rect x="86" y="42" width="32" height="22" rx="5" fill="#2A2D64" stroke="#8E86FF" strokeOpacity="0.7" />
          <rect x="124" y="42" width="32" height="22" rx="5" fill="#7167F5" stroke="#C4C0FF" />
          <rect x="162" y="42" width="32" height="22" rx="5" fill="#2A2D64" stroke="#8E86FF" strokeOpacity="0.7" />
          <rect x="200" y="42" width="32" height="22" rx="5" fill="#2A2D64" stroke="#8E86FF" strokeOpacity="0.7" />
          <circle cx="140" cy="96" r="4" fill="#34D399" />
          <circle cx="262" cy="52" r="4" fill="#C4C0FF" />
        </svg>
      );
    case 'science':
      return (
        <svg viewBox="0 0 320 180" className="h-full w-full" aria-hidden="true">
          <defs>
            <radialGradient id={gradId} cx="50%" cy="50%" r="70%">
              <stop offset="0%" stopColor="#1E2044" />
              <stop offset="100%" stopColor="#0E1025" />
            </radialGradient>
          </defs>
          <rect width="320" height="180" fill={`url(#${gradId})`} />
          <circle cx="160" cy="84" r="42" fill="none" stroke="#8C84FF" strokeOpacity="0.35" strokeWidth="1.4" />
          <circle cx="160" cy="84" r="26" fill="none" stroke="#C4C0FF" strokeOpacity="0.55" strokeWidth="1.4" />
          <ellipse cx="160" cy="84" rx="12" ry="26" fill="none" stroke="#7167F5" strokeOpacity="0.75" strokeWidth="1.4" />
          <circle cx="160" cy="58" r="3" fill="#FFFFFF" />
          <circle cx="186" cy="84" r="2.8" fill="#A5B4FC" />
          <circle cx="134" cy="84" r="2.8" fill="#7167F5" />
        </svg>
      );
    case 'space':
      return (
        <svg viewBox="0 0 320 180" className="h-full w-full" aria-hidden="true">
          <defs>
            <radialGradient id={gradId} cx="50%" cy="50%" r="70%">
              <stop offset="0%" stopColor="#1A183B" />
              <stop offset="100%" stopColor="#0C0C1D" />
            </radialGradient>
          </defs>
          <rect width="320" height="180" fill={`url(#${gradId})`} />
          <ellipse cx="160" cy="86" rx="86" ry="18" fill="none" stroke="#F59E0B" strokeOpacity="0.55" strokeWidth="1.6" />
          <ellipse cx="160" cy="86" rx="64" ry="12" fill="none" stroke="#C4C0FF" strokeOpacity="0.6" strokeWidth="1.4" />
          <circle cx="160" cy="84" r="22" fill="#05050D" stroke="#A5B4FC" strokeOpacity="0.8" strokeWidth="1.6" />
        </svg>
      );
    case 'technology':
      return (
        <svg viewBox="0 0 320 180" className="h-full w-full" aria-hidden="true">
          <defs>
            <radialGradient id={gradId} cx="50%" cy="45%" r="70%">
              <stop offset="0%" stopColor="#18264A" />
              <stop offset="100%" stopColor="#0B1124" />
            </radialGradient>
          </defs>
          <rect width="320" height="180" fill={`url(#${gradId})`} />
          <path d="M96 96 L160 54 L224 96 L160 116 Z" fill="none" stroke="#818CF8" strokeOpacity="0.65" strokeWidth="1.5" />
          <circle cx="160" cy="54" r="5" fill="#E0E7FF" />
          <circle cx="96" cy="96" r="4.5" fill="#38BDF8" />
          <circle cx="224" cy="96" r="4.5" fill="#38BDF8" />
          <circle cx="160" cy="116" r="4" fill="#7167F5" />
        </svg>
      );
    case 'philosophy':
      return (
        <svg viewBox="0 0 320 180" className="h-full w-full" aria-hidden="true">
          <defs>
            <radialGradient id={gradId} cx="50%" cy="42%" r="68%">
              <stop offset="0%" stopColor="#34265D" />
              <stop offset="55%" stopColor="#1B1638" />
              <stop offset="100%" stopColor="#0D0B1D" />
            </radialGradient>
          </defs>
          <rect width="320" height="180" fill={`url(#${gradId})`} />
          {/* Radiant sacred-geometry halo & rays */}
          <circle cx="160" cy="76" r="46" fill="none" stroke="#FDE68A" strokeOpacity="0.28" strokeWidth="1.2" />
          <circle cx="160" cy="76" r="30" fill="none" stroke="#C4C0FF" strokeOpacity="0.48" strokeWidth="1.4" />
          <circle cx="160" cy="76" r="10" fill="#FDE68A" fillOpacity="0.85" />
          <line x1="160" y1="20" x2="160" y2="132" stroke="#FDE68A" strokeOpacity="0.22" strokeWidth="1.2" />
          <line x1="104" y1="76" x2="216" y2="76" stroke="#FDE68A" strokeOpacity="0.22" strokeWidth="1.2" />
          <line x1="122" y1="38" x2="198" y2="114" stroke="#C4C0FF" strokeOpacity="0.2" strokeWidth="1.1" />
          <line x1="198" y1="38" x2="122" y2="114" stroke="#C4C0FF" strokeOpacity="0.2" strokeWidth="1.1" />
        </svg>
      );
    case 'energy':
      return (
        <svg viewBox="0 0 320 180" className="h-full w-full" aria-hidden="true">
          <defs>
            <radialGradient id={gradId} cx="50%" cy="50%" r="70%">
              <stop offset="0%" stopColor="#132A29" />
              <stop offset="100%" stopColor="#0A1415" />
            </radialGradient>
          </defs>
          <rect width="320" height="180" fill={`url(#${gradId})`} />
          <rect x="96" y="78" width="22" height="34" rx="4" fill="#10B981" fillOpacity="0.35" stroke="#34D399" strokeOpacity="0.7" />
          <rect x="132" y="64" width="22" height="48" rx="4" fill="#10B981" fillOpacity="0.5" stroke="#34D399" strokeOpacity="0.8" />
          <rect x="168" y="50" width="22" height="62" rx="4" fill="#10B981" fillOpacity="0.75" stroke="#6EE7B7" />
          <rect x="204" y="40" width="22" height="72" rx="4" fill="#34D399" fillOpacity="0.85" stroke="#A7F3D0" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 320 180" className="h-full w-full" aria-hidden="true">
          <defs>
            <radialGradient id={gradId} cx="50%" cy="45%" r="72%">
              <stop offset="0%" stopColor="#262152" />
              <stop offset="100%" stopColor="#111026" />
            </radialGradient>
          </defs>
          <rect width="320" height="180" fill={`url(#${gradId})`} />
          <circle cx="160" cy="76" r="34" fill="none" stroke="#8E86FF" strokeOpacity="0.45" strokeWidth="1.5" />
          <path d="M100 76 L130 76 M190 76 L220 76 M160 28 L160 42" stroke="#C4C0FF" strokeOpacity="0.45" strokeWidth="1.4" strokeLinecap="round" />
          <circle cx="160" cy="76" r="10" fill="#7167F5" />
          <circle cx="96" cy="76" r="4" fill="#A5B4FC" />
          <circle cx="224" cy="76" r="4" fill="#A5B4FC" />
        </svg>
      );
  }
}

const CATEGORY_BADGE_LABELS: Record<TopicVisualCategory, string> = {
  algorithms: 'Algorithms & Code',
  science: 'Science & Biology',
  space: 'Space & Physics',
  technology: 'Tech & Systems',
  philosophy: 'Ideas & Culture',
  energy: 'Energy & Math',
  general: 'Concept Explainer',
};

export function ProjectThumbnail({ variant, title, topic, thumbnailUrl }: ProjectThumbnailProps) {
  if (thumbnailUrl) {
    return (
      <img
        src={thumbnailUrl}
        alt={title ? `${title} thumbnail` : 'Project video thumbnail'}
        className="h-full w-full object-cover"
      />
    );
  }

  const labelSource = (title || topic || '').trim();
  const category: TopicVisualCategory = labelSource
    ? resolveTopicCategory(labelSource)
    : variant === 'brain' || variant === 'crispr'
      ? 'science'
      : variant === 'black-hole'
        ? 'space'
        : variant === 'internet'
          ? 'technology'
          : variant === 'electric-vehicle' || variant === 'climate'
            ? 'energy'
            : 'general';

  return (
    <div className="relative h-full w-full">
      <TopicSvgArtwork category={category} />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-2.5 left-2.5 rounded-md bg-black/55 px-2 py-0.5 text-[10px] font-medium text-white/85 backdrop-blur-sm"
      >
        {CATEGORY_BADGE_LABELS[category]}
      </span>
    </div>
  );
}
