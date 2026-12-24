import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateProjectInput,
  ProjectDashboardStatus,
  ProjectDto,
  UpdateProjectInput,
} from '@aivelo/shared';
import axios from 'axios';
import {
  FileText,
  FolderPlus,
  Plus,
  PlusCircle,
  Search,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { LoadingState } from '@/components/common/LoadingState';
import { useSession } from '@/features/auth/hooks/useSession';
import { InstagramSummaryCard } from '@/features/dashboard/components/InstagramSummaryCard';
import { CreateProjectModal } from '@/features/projects/components/CreateProjectModal';
import { DeleteProjectDialog } from '@/features/projects/components/DeleteProjectDialog';
import { ProjectCard } from '@/features/projects/components/ProjectCard';
import { RenameProjectModal } from '@/features/projects/components/RenameProjectModal';
import { fetchApiHealth } from '@/services/health';
import {
  createProject,
  deleteProject,
  listProjects,
  updateProject,
} from '@/services/projects';

type FilterTab = 'ALL' | ProjectDashboardStatus;
type SortOption = 'recent' | 'title';

function extractErrorMessage(error: unknown, fallback: string): string {
  if (axios.isAxiosError(error)) {
    const apiMessage = (error.response?.data as { error?: { message?: string } } | undefined)?.error
      ?.message;
    if (apiMessage) {
      return apiMessage;
    }
  }
  return fallback;
}

export function DashboardPage() {
  const { user } = useSession();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const initialQuery = searchParams.get('q') ?? '';

  const [activeFilter, setActiveFilter] = useState<FilterTab>('ALL');
  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [sortBy, setSortBy] = useState<SortOption>('recent');

  const [createOpen, setCreateOpen] = useState(false);
  const [createInitialTitle, setCreateInitialTitle] = useState('');
  const [renameTarget, setRenameTarget] = useState<ProjectDto | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProjectDto | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);

  const { data: health, isLoading: healthLoading, isError: healthError } = useQuery({
    queryKey: ['api-health'],
    queryFn: fetchApiHealth,
  });

  const projectsQuery = useQuery({
    queryKey: ['projects'],
    queryFn: () => listProjects({ limit: 100 }),
  });

  const createMutation = useMutation({
    mutationFn: (input: CreateProjectInput) => createProject(input),
    onSuccess: async () => {
      setMutationError(null);
      setCreateOpen(false);
      setCreateInitialTitle('');
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (error) => {
      setMutationError(extractErrorMessage(error, 'Could not create project. Please try again.'));
    },
  });

  const renameMutation = useMutation({
    mutationFn: ({ projectId, input }: { projectId: string; input: UpdateProjectInput }) =>
      updateProject(projectId, input),
    onSuccess: async () => {
      setMutationError(null);
      setRenameTarget(null);
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (error) => {
      setMutationError(extractErrorMessage(error, 'Could not rename project. Please try again.'));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (projectId: string) => deleteProject(projectId),
    onSuccess: async () => {
      setMutationError(null);
      setDeleteTarget(null);
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (error) => {
      setMutationError(extractErrorMessage(error, 'Could not delete project. Please try again.'));
    },
  });

  const firstName = user?.name?.trim().split(/\s+/)[0] || 'Creator';
  const projects = useMemo(() => projectsQuery.data?.data ?? [], [projectsQuery.data]);

  const counts = useMemo(() => {
    const result: Record<FilterTab, number> = {
      ALL: projects.length,
      DRAFT: 0,
      GENERATING: 0,
      READY: 0,
      SCHEDULED: 0,
      PUBLISHED: 0,
      NEEDS_ATTENTION: 0,
    };
    for (const item of projects) {
      result[item.status] += 1;
    }
    return result;
  }, [projects]);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = projects.filter((project) => {
      if (activeFilter !== 'ALL' && project.status !== activeFilter) {
        return false;
      }
      if (!q) {
        return true;
      }
      return project.title.toLowerCase().includes(q);
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'title') {
        return a.title.localeCompare(b.title);
      }
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
  }, [projects, activeFilter, searchQuery, sortBy]);

  const filterTabs: Array<{ id: FilterTab; label: string; count?: number; dot?: boolean }> = [
    { id: 'ALL', label: 'All' },
    { id: 'READY', label: 'Ready', count: counts.READY },
    { id: 'DRAFT', label: 'Drafts', count: counts.DRAFT },
    { id: 'SCHEDULED', label: 'Scheduled', count: counts.SCHEDULED },
    { id: 'PUBLISHED', label: 'Published', count: counts.PUBLISHED },
    { id: 'NEEDS_ATTENTION', label: 'Needs attention', count: counts.NEEDS_ATTENTION, dot: true },
  ];

  const openCreateModal = (title = '') => {
    setMutationError(null);
    setCreateInitialTitle(title);
    setCreateOpen(true);
  };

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
              <button
                type="button"
                onClick={() => openCreateModal()}
                className="inline-flex h-10 items-center gap-2 rounded-[10px] bg-aivelo-accent px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-aivelo-accent-hover"
              >
                <PlusCircle className="h-4 w-4" aria-hidden="true" />
                <span>Start creating</span>
              </button>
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
              {counts.ALL}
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
                      active ? 'bg-white/20 text-white' : 'bg-aivelo-bg text-aivelo-muted'
                    }`}
                  >
                    {tab.count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {/* Live project cards grid */}
        {projectsQuery.isLoading ? (
          <LoadingState label="Loading your projects…" />
        ) : projectsQuery.isError ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 px-6 py-8 text-center">
            <p className="text-sm font-semibold text-red-700">Could not load your projects.</p>
            <p className="mt-1 text-xs text-red-600">
              Make sure <code className="rounded bg-white/80 px-1">@aivelo/api</code> is running and
              try again.
            </p>
            <button
              type="button"
              onClick={() => void projectsQuery.refetch()}
              className="mt-4 rounded-[10px] border border-red-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
            >
              Retry
            </button>
          </div>
        ) : projects.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-aivelo-active-border bg-white px-6 py-14 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-aivelo-lavender text-aivelo-primary">
              <FolderPlus className="h-6 w-6" aria-hidden="true" />
            </div>
            <h3 className="mt-4 text-base font-semibold text-aivelo-ink">
              Create your first explainer video
            </h3>
            <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-aivelo-muted">
              No projects yet in your private workspace. Try starting with a topic like{' '}
              <button
                type="button"
                onClick={() => openCreateModal('How Does Binary Search Work?')}
                className="font-semibold text-aivelo-primary underline underline-offset-2 hover:text-aivelo-accent-hover"
              >
                “How Does Binary Search Work?”
              </button>
            </p>
            <button
              type="button"
              onClick={() => openCreateModal()}
              className="mt-5 inline-flex items-center gap-1.5 rounded-[10px] bg-aivelo-accent px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-aivelo-accent-hover"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Create video</span>
            </button>
          </div>
        ) : filteredProjects.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-aivelo-active-border bg-white px-6 py-12 text-center">
            <p className="text-sm font-medium text-aivelo-ink">No matching projects found</p>
            <p className="mt-1 text-xs text-aivelo-muted">
              Try clearing your search or switching to another status filter.
            </p>
            <button
              type="button"
              onClick={() => {
                setActiveFilter('ALL');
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
              <ProjectCard
                key={project.id}
                project={project}
                onRename={(p) => {
                  setMutationError(null);
                  setRenameTarget(p);
                }}
                onDelete={(p) => {
                  setMutationError(null);
                  setDeleteTarget(p);
                }}
              />
            ))}
          </div>
        )}
      </section>

      <CreateProjectModal
        open={createOpen}
        initialTitle={createInitialTitle}
        isSubmitting={createMutation.isPending}
        errorMessage={mutationError}
        onClose={() => {
          setMutationError(null);
          setCreateOpen(false);
          setCreateInitialTitle('');
        }}
        onSubmit={(input) => createMutation.mutateAsync(input).then(() => undefined)}
      />

      <RenameProjectModal
        project={renameTarget}
        isSubmitting={renameMutation.isPending}
        errorMessage={mutationError}
        onClose={() => {
          setMutationError(null);
          setRenameTarget(null);
        }}
        onSubmit={(projectId, input) =>
          renameMutation.mutateAsync({ projectId, input }).then(() => undefined)
        }
      />

      <DeleteProjectDialog
        project={deleteTarget}
        isDeleting={deleteMutation.isPending}
        errorMessage={mutationError}
        onClose={() => {
          setMutationError(null);
          setDeleteTarget(null);
        }}
        onConfirm={(projectId) => deleteMutation.mutateAsync(projectId).then(() => undefined)}
      />
    </div>
  );
}
