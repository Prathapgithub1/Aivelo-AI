import { useQuery } from '@tanstack/react-query';
import {
  Clock,
  FileText,
  MoreVertical,
  PlusCircle,
  Search,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useSession } from '@/features/auth/hooks/useSession';
import { InstagramSummaryCard } from '@/features/dashboard/components/InstagramSummaryCard';
import { ProjectThumbnail } from '@/features/dashboard/components/ProjectThumbnail';
import {
  SAMPLE_DASHBOARD_PROJECTS,
  type DashboardFilter,
  type DashboardProjectCard,
} from '@/features/dashboard/data/sampleProjects';
import { fetchApiHealth } from '@/services/health';

type SortOption = 'recent' | 'title' | 'duration';

function getBadgeClasses(tone: DashboardProjectCard['badgeTone']): string {
  switch (tone) {
    case 'success':
      return 'bg-[#0E2F26]/90 text-[#6EE7B7]';
    case 'emerald':
      return 'bg-[#0C352B]/90 text-[#34D399]';
    case 'violet':
      return 'bg-[#5144D3]/95 text-white';
    case 'warning':
      return 'bg-[#5A3408]/95 text-[#FCD34D]';
    case 'neutral':
      return 'bg-white/95 text-[#202033]';
  }
}

export function DashboardPage() {
  const { user } = useSession();
  const [searchParams] = useSearchParams();
  const initialQuery = searchParams.get('q') ?? '';

  const [activeFilter, setActiveFilter] = useState<DashboardFilter>('all');
  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [sortBy, setSortBy] = useState<SortOption>('recent');

  const { data: health, isLoading: healthLoading, isError: healthError } = useQuery({
    queryKey: ['api-health'],
    queryFn: fetchApiHealth,
  });

  const firstName = user?.name?.trim().split(/\s+/)[0] || 'Creator';

  const counts = useMemo(() => {
    const result = {
      all: SAMPLE_DASHBOARD_PROJECTS.length,
      ready: 0,
      drafts: 0,
      scheduled: 0,
      published: 0,
      needs_attention: 0,
    };
    for (const item of SAMPLE_DASHBOARD_PROJECTS) {
      result[item.category] += 1;
    }
    return result;
  }, []);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = SAMPLE_DASHBOARD_PROJECTS.filter((project) => {
      if (activeFilter !== 'all' && project.category !== activeFilter) {
        return false;
      }
      if (!q) {
        return true;
      }
      return (
        project.title.toLowerCase().includes(q) ||
        project.subtitle.toLowerCase().includes(q) ||
        project.badgeLabel.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'title') return a.title.localeCompare(b.title);
      if (sortBy === 'duration') return a.durationSeconds - b.durationSeconds;
      return a.updatedOrder - b.updatedOrder;
    });
  }, [activeFilter, searchQuery, sortBy]);

  const filterTabs: Array<{ id: DashboardFilter; label: string; count?: number; dot?: boolean }> = [
    { id: 'all', label: 'All' },
    { id: 'ready', label: 'Ready', count: counts.ready },
    { id: 'drafts', label: 'Drafts', count: counts.drafts },
    { id: 'scheduled', label: 'Scheduled', count: counts.scheduled },
    { id: 'published', label: 'Published', count: counts.published },
    { id: 'needs_attention', label: 'Needs attention', count: counts.needs_attention, dot: true },
  ];

  return (
    <div className="space-y-8">
      {/* Hero + Instagram summary row */}
      <section className="grid grid-cols-1 gap-5 xl:grid-cols-[1fr_310px]">
        <div className="flex flex-col justify-between rounded-2xl border border-aivelo-hairline bg-gradient-to-br from-[#F4F2FF] via-[#FAF9FF] to-white p-6 shadow-card sm:p-8">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-aivelo-lavender px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-aivelo-primary">
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                AI Educational Video Engine
              </span>
              <span className="text-aivelo-muted">Welcome back, {firstName}!</span>
            </div>

            <h1 className="max-w-xl text-3xl font-bold leading-tight tracking-tight text-aivelo-ink sm:text-[34px]">
              What would you like to teach the world today?
            </h1>

            <p className="max-w-xl text-sm leading-relaxed text-aivelo-muted">
              Transform an idea or teaching notes into a beautifully narrated 60–90s educational
              video in minutes. High precision diagrams, dynamic storyboards, and custom voiceover.
            </p>
          </div>

          <div className="mt-7 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <Link
                to="/create"
                className="inline-flex h-10 items-center gap-2 rounded-[10px] bg-aivelo-accent px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-aivelo-accent-hover"
              >
                <PlusCircle className="h-4 w-4" aria-hidden="true" />
                <span>Start creating</span>
              </Link>
              <Link
                to="/create?mode=notes"
                className="inline-flex h-10 items-center gap-2 rounded-[10px] border border-aivelo-hairline bg-white px-4 text-sm font-medium text-aivelo-ink transition-colors hover:border-aivelo-active-border hover:bg-aivelo-bg"
              >
                <FileText className="h-4 w-4 text-aivelo-muted" aria-hidden="true" />
                <span>Paste script or notes</span>
              </Link>
            </div>

            <div className="inline-flex items-center gap-1.5 text-xs text-aivelo-muted">
              <span
                className={`h-2 w-2 rounded-full ${
                  healthLoading
                    ? 'bg-aivelo-muted/40'
                    : healthError
                      ? 'bg-aivelo-warning'
                      : 'bg-aivelo-success'
                }`}
                aria-hidden="true"
              />
              <span>
                {healthLoading
                  ? 'Checking API…'
                  : healthError
                    ? 'API offline'
                    : `API ${health?.status ?? 'ok'}`}
              </span>
            </div>
          </div>
        </div>

        <InstagramSummaryCard />
      </section>

      {/* Projects section */}
      <section className="space-y-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-xl font-bold tracking-tight text-aivelo-ink">Your projects</h2>
            <span className="rounded-full bg-aivelo-lavender px-2 py-0.5 text-xs font-semibold text-aivelo-primary">
              {counts.all}
            </span>
            <span className="rounded-full border border-aivelo-hairline bg-white px-2.5 py-0.5 text-[11px] font-medium text-aivelo-muted">
              Preview data · API pending
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 sm:flex-initial">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-aivelo-muted"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search your educational videos..."
                aria-label="Search your educational videos"
                className="w-full rounded-[10px] border border-aivelo-hairline bg-white py-2 pl-8 pr-3 text-xs text-aivelo-ink placeholder:text-aivelo-muted transition-colors focus:border-aivelo-accent focus:outline-none focus:ring-2 focus:ring-aivelo-accent/15 sm:w-64"
              />
            </div>

            <div className="relative inline-flex items-center">
              <SlidersHorizontal
                className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-aivelo-muted"
                aria-hidden="true"
              />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                aria-label="Sort projects"
                className="h-[34px] rounded-[10px] border border-aivelo-hairline bg-white pl-8 pr-7 text-xs font-medium text-aivelo-ink focus:border-aivelo-accent focus:outline-none focus:ring-2 focus:ring-aivelo-accent/15"
              >
                <option value="recent">Recently edited</option>
                <option value="title">Title (A–Z)</option>
                <option value="duration">Duration</option>
              </select>
            </div>
          </div>
        </div>

        {/* Filter pills */}
        <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Filter projects">
          {filterTabs.map((tab) => {
            const active = activeFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveFilter(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-aivelo-primary text-white shadow-sm'
                    : 'border border-aivelo-hairline bg-white text-aivelo-ink/75 hover:border-aivelo-active-border hover:bg-aivelo-bg'
                }`}
              >
                {tab.dot ? (
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      active ? 'bg-amber-300' : 'bg-aivelo-warning'
                    }`}
                    aria-hidden="true"
                  />
                ) : null}
                <span>{tab.label}</span>
                {typeof tab.count === 'number' ? (
                  <span
                    className={`rounded-md px-1.5 py-0.2 text-[10px] font-semibold ${
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-aivelo-bg text-aivelo-muted'
                    }`}
                  >
                    {tab.count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {/* Project cards grid */}
        {filteredProjects.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-aivelo-active-border bg-white px-6 py-12 text-center">
            <p className="text-sm font-medium text-aivelo-ink">No matching projects found</p>
            <p className="mt-1 text-xs text-aivelo-muted">
              Try clearing your search or switching to another status filter.
            </p>
            <button
              type="button"
              onClick={() => {
                setActiveFilter('all');
                setSearchQuery('');
              }}
              className="mt-4 rounded-[10px] border border-aivelo-hairline bg-aivelo-bg px-3.5 py-1.5 text-xs font-semibold text-aivelo-ink hover:bg-aivelo-lavender hover:text-aivelo-primary"
            >
              Reset filters
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {filteredProjects.map((project) => (
              <article
                key={project.id}
                className="group overflow-hidden rounded-2xl border border-aivelo-hairline bg-white p-3 shadow-card transition-all hover:border-aivelo-active-border hover:shadow-card-hover"
              >
                <div className="relative aspect-[16/9] overflow-hidden rounded-xl bg-[#0F1226]">
                  <ProjectThumbnail variant={project.thumbnail} />

                  <span
                    className={`absolute left-2.5 top-2.5 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold backdrop-blur-sm ${getBadgeClasses(
                      project.badgeTone,
                    )}`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        project.badgeTone === 'success' || project.badgeTone === 'emerald'
                          ? 'bg-[#34D399]'
                          : project.badgeTone === 'warning'
                            ? 'bg-[#FBBF24]'
                            : project.badgeTone === 'violet'
                              ? 'bg-white'
                              : 'bg-aivelo-primary'
                      }`}
                      aria-hidden="true"
                    />
                    {project.badgeLabel}
                  </span>

                  <span className="absolute bottom-2.5 right-2.5 rounded-md bg-black/75 px-2 py-0.5 text-[10px] font-semibold text-white">
                    {project.durationLabel}
                  </span>
                </div>

                <div className="px-1 pb-1 pt-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-semibold text-aivelo-ink">
                        {project.title}
                      </h3>
                      <p
                        className={`mt-0.5 truncate text-xs ${
                          project.isWarningSubtitle
                            ? 'font-medium text-amber-700'
                            : 'text-aivelo-muted'
                        }`}
                      >
                        {project.subtitle}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label={`More actions for ${project.title}`}
                      className="rounded-lg p-1 text-aivelo-muted transition-colors hover:bg-aivelo-bg hover:text-aivelo-ink"
                    >
                      <MoreVertical className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="mt-3.5 flex items-center justify-between border-t border-aivelo-hairline pt-3 text-xs">
                    <span className="inline-flex items-center gap-1.5 text-aivelo-muted">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      {project.metaLabel}
                    </span>
                    <Link
                      to={project.actionTo}
                      className={`font-semibold transition-colors ${
                        project.isWarningSubtitle
                          ? 'text-amber-700 hover:text-amber-800'
                          : 'text-aivelo-primary hover:text-aivelo-accent-hover'
                      }`}
                    >
                      {project.actionLabel}
                    </Link>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
