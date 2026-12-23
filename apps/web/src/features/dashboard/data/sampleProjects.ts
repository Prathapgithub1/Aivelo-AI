export type DashboardFilter =
  | 'all'
  | 'ready'
  | 'drafts'
  | 'scheduled'
  | 'published'
  | 'needs_attention';

export type ThumbnailVariant =
  | 'brain'
  | 'black-hole'
  | 'internet'
  | 'electric-vehicle'
  | 'crispr'
  | 'climate';

export interface DashboardProjectCard {
  id: string;
  title: string;
  subtitle: string;
  category: Exclude<DashboardFilter, 'all'>;
  badgeLabel: string;
  badgeTone: 'success' | 'violet' | 'emerald' | 'warning' | 'neutral';
  durationLabel: string;
  durationSeconds: number;
  metaLabel: string;
  updatedOrder: number;
  actionLabel: string;
  actionTo: string;
  thumbnail: ThumbnailVariant;
  isWarningSubtitle?: boolean;
}

/**
 * Sample preview cards matching the Stitch "Aivelo Dashboard - Creative Studio" layout.
 * Replace with GET /api/v1/projects once task P1-23 is implemented.
 */
export const SAMPLE_DASHBOARD_PROJECTS: DashboardProjectCard[] = [
  {
    id: 'demo-human-brain',
    title: 'How Does the Human Brain Work?',
    subtitle: 'Cognitive Neuroscience 101',
    category: 'ready',
    badgeLabel: 'Ready',
    badgeTone: 'success',
    durationLabel: '1:18 min',
    durationSeconds: 78,
    metaLabel: 'Updated 2 hours ago',
    updatedOrder: 1,
    actionLabel: 'Open editor',
    actionTo: '/projects/demo-human-brain/preview',
    thumbnail: 'brain',
  },
  {
    id: 'demo-black-holes',
    title: 'Understanding Black Holes',
    subtitle: 'Astrophysics & Relativity',
    category: 'scheduled',
    badgeLabel: 'Tomorrow, 10:00 AM',
    badgeTone: 'violet',
    durationLabel: '1:24 min',
    durationSeconds: 84,
    metaLabel: 'Updated yesterday',
    updatedOrder: 2,
    actionLabel: 'View queue',
    actionTo: '/scheduled',
    thumbnail: 'black-hole',
  },
  {
    id: 'demo-internet',
    title: 'How Does the Internet Work?',
    subtitle: 'Computer Science Architecture',
    category: 'published',
    badgeLabel: 'Published',
    badgeTone: 'emerald',
    durationLabel: '1:05 min',
    durationSeconds: 65,
    metaLabel: 'Published 3 days ago',
    updatedOrder: 3,
    actionLabel: 'Open preview',
    actionTo: '/projects/demo-internet/preview',
    thumbnail: 'internet',
  },
  {
    id: 'demo-ev',
    title: 'The Science Behind Electric Vehicles',
    subtitle: 'Missing narration on Scene #4',
    category: 'needs_attention',
    badgeLabel: 'Audio track needs review',
    badgeTone: 'warning',
    durationLabel: '1:12 min',
    durationSeconds: 72,
    metaLabel: 'Updated 4 hours ago',
    updatedOrder: 4,
    actionLabel: 'Fix issue',
    actionTo: '/projects/demo-ev/generation',
    thumbnail: 'electric-vehicle',
    isWarningSubtitle: true,
  },
  {
    id: 'demo-crispr',
    title: 'CRISPR & Gene Editing Explained',
    subtitle: 'Molecular Biology & Medicine',
    category: 'drafts',
    badgeLabel: 'Storyboard: 4/6 scenes',
    badgeTone: 'neutral',
    durationLabel: '~1:30 min',
    durationSeconds: 90,
    metaLabel: 'Edited Oct 14',
    updatedOrder: 5,
    actionLabel: 'Continue draft',
    actionTo: '/projects/demo-crispr/storyboard',
    thumbnail: 'crispr',
  },
  {
    id: 'demo-climate',
    title: 'The Physics of Climate Science',
    subtitle: 'Thermodynamics & Planetary Systems',
    category: 'drafts',
    badgeLabel: 'Script drafted',
    badgeTone: 'neutral',
    durationLabel: '~1:15 min',
    durationSeconds: 75,
    metaLabel: 'Edited Oct 10',
    updatedOrder: 6,
    actionLabel: 'Generate storyboard',
    actionTo: '/projects/demo-climate/notes',
    thumbnail: 'climate',
  },
];
