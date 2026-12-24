import type { ProjectDashboardStatus, ProjectDto } from '@aivelo/shared';
import { Clock, MoreVertical, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ProjectThumbnail } from '@/features/dashboard/components/ProjectThumbnail';
import type { ThumbnailVariant } from '@/features/dashboard/data/sampleProjects';

interface ProjectCardProps {
  project: ProjectDto;
  onRename: (project: ProjectDto) => void;
  onDelete: (project: ProjectDto) => void;
}

const THUMBNAIL_VARIANTS: ThumbnailVariant[] = [
  'brain',
  'black-hole',
  'internet',
  'electric-vehicle',
  'crispr',
  'climate',
];

function getThumbnailForProject(id: string): ThumbnailVariant {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  }
  return THUMBNAIL_VARIANTS[hash % THUMBNAIL_VARIANTS.length]!;
}

const STATUS_META: Record<
  ProjectDashboardStatus,
  { label: string; badgeClass: string; dotClass: string; actionLabel: string; routeSuffix: string }
> = {
  DRAFT: {
    label: 'Draft',
    badgeClass: 'bg-white/95 text-[#202033]',
    dotClass: 'bg-aivelo-primary',
    actionLabel: 'Continue draft',
    routeSuffix: 'notes',
  },
  GENERATING: {
    label: 'Generating',
    badgeClass: 'bg-[#EEF2FF]/95 text-[#4338CA]',
    dotClass: 'bg-[#6366F1]',
    actionLabel: 'View progress',
    routeSuffix: 'generation',
  },
  READY: {
    label: 'Ready',
    badgeClass: 'bg-[#0E2F26]/90 text-[#6EE7B7]',
    dotClass: 'bg-[#34D399]',
    actionLabel: 'Open preview',
    routeSuffix: 'preview',
  },
  SCHEDULED: {
    label: 'Scheduled',
    badgeClass: 'bg-[#5144D3]/95 text-white',
    dotClass: 'bg-white',
    actionLabel: 'View queue',
    routeSuffix: 'preview',
  },
  PUBLISHED: {
    label: 'Published',
    badgeClass: 'bg-[#0C352B]/90 text-[#34D399]',
    dotClass: 'bg-[#34D399]',
    actionLabel: 'Open preview',
    routeSuffix: 'preview',
  },
  NEEDS_ATTENTION: {
    label: 'Needs attention',
    badgeClass: 'bg-[#5A3408]/95 text-[#FCD34D]',
    dotClass: 'bg-[#FBBF24]',
    actionLabel: 'Review issue',
    routeSuffix: 'generation',
  },
};

function formatUpdatedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return 'Updated recently';
  }
  const diffMs = Date.now() - date.getTime();
  const diffMinutes = Math.floor(diffMs / 60_000);
  if (diffMinutes < 1) return 'Updated just now';
  if (diffMinutes < 60) return `Updated ${diffMinutes}m ago`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `Updated ${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `Updated ${diffDays}d ago`;
  return `Updated ${date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
}

export function ProjectCard({ project, onRename, onDelete }: ProjectCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const meta = STATUS_META[project.status];
  const openTo = `/projects/${project.id}/${meta.routeSuffix}`;

  return (
    <article className="group relative overflow-visible rounded-2xl border border-aivelo-hairline bg-white p-3 shadow-card transition-all hover:border-aivelo-active-border hover:shadow-card-hover">
      <Link
        to={openTo}
        className="relative block aspect-[16/9] overflow-hidden rounded-xl bg-[#0F1226]"
      >
        <ProjectThumbnail variant={getThumbnailForProject(project.id)} />

        <span
          className={`absolute left-2.5 top-2.5 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold backdrop-blur-sm ${meta.badgeClass}`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} aria-hidden="true" />
          {meta.label}
        </span>

        <span className="absolute bottom-2.5 right-2.5 rounded-md bg-black/75 px-2 py-0.5 text-[10px] font-semibold text-white">
          9:16
        </span>
      </Link>

      <div className="px-1 pb-1 pt-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold text-aivelo-ink">{project.title}</h3>
            <p className="mt-0.5 truncate text-xs text-aivelo-muted">
              {project.status === 'DRAFT' ? 'Ready for idea & storyboard' : 'Educational explainer'}
            </p>
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-label={`More actions for ${project.title}`}
              aria-expanded={menuOpen}
              className="rounded-lg p-1 text-aivelo-muted transition-colors hover:bg-aivelo-bg hover:text-aivelo-ink"
            >
              <MoreVertical className="h-4 w-4" aria-hidden="true" />
            </button>

            {menuOpen ? (
              <div className="absolute right-0 z-20 mt-1 w-36 rounded-xl border border-aivelo-hairline bg-white p-1 shadow-lg">
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onRename(project);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-aivelo-ink hover:bg-aivelo-bg"
                >
                  <Pencil className="h-3.5 w-3.5 text-aivelo-muted" aria-hidden="true" />
                  <span>Rename</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onDelete(project);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Delete</span>
                </button>
              </div>
            ) : null}
          </div>
        </div>

        <div className="mt-3.5 flex items-center justify-between border-t border-aivelo-hairline pt-3 text-xs">
          <span className="inline-flex items-center gap-1.5 text-aivelo-muted">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            {formatUpdatedAt(project.updatedAt)}
          </span>
          <Link
            to={openTo}
            className="font-semibold text-aivelo-primary transition-colors hover:text-aivelo-accent-hover"
          >
            {meta.actionLabel}
          </Link>
        </div>
      </div>
    </article>
  );
}
