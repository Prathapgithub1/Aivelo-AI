import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateProjectInput,
  ProjectDashboardStatus,
  ProjectDto,
  UpdateProjectInput,
} from '@aivelo/shared';
import axios from 'axios';
import { FolderPlus, Plus, Search, SlidersHorizontal } from 'lucide-react';
import { useMemo, useState } from 'react';
import { LoadingState } from '@/components/common/LoadingState';
import { CreateProjectModal } from '@/features/projects/components/CreateProjectModal';
import { DeleteProjectDialog } from '@/features/projects/components/DeleteProjectDialog';
import { ProjectCard } from '@/features/projects/components/ProjectCard';
import { RenameProjectModal } from '@/features/projects/components/RenameProjectModal';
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

export function ProjectsPage() {
  const queryClient = useQueryClient();
  const [activeFilter, setActiveFilter] = useState<FilterTab>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('recent');

  const [createOpen, setCreateOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<ProjectDto | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProjectDto | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);

  const projectsQuery = useQuery({
    queryKey: ['projects'],
    queryFn: () => listProjects({ limit: 100 }),
  });

  const createMutation = useMutation({
    mutationFn: (input: CreateProjectInput) => createProject(input),
    onSuccess: async () => {
      setMutationError(null);
      setCreateOpen(false);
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
    for (const p of projects) {
      result[p.status] += 1;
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

  const filterTabs: Array<{ id: FilterTab; label: string; count?: number }> = [
    { id: 'ALL', label: 'All', count: counts.ALL },
    { id: 'DRAFT', label: 'Drafts', count: counts.DRAFT },
    { id: 'GENERATING', label: 'Generating', count: counts.GENERATING },
    { id: 'READY', label: 'Ready', count: counts.READY },
    { id: 'SCHEDULED', label: 'Scheduled', count: counts.SCHEDULED },
    { id: 'PUBLISHED', label: 'Published', count: counts.PUBLISHED },
    { id: 'NEEDS_ATTENTION', label: 'Needs attention', count: counts.NEEDS_ATTENTION },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-aivelo-ink">My Projects</h1>
            <span className="rounded-full bg-aivelo-lavender px-2.5 py-0.5 text-xs font-semibold text-aivelo-primary">
              {counts.ALL}
            </span>
          </div>
          <p className="mt-1 text-sm text-aivelo-muted">
            Create, rename, organize, and manage your private educational explainer videos.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setMutationError(null);
            setCreateOpen(true);
          }}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-[10px] bg-aivelo-accent px-4 text-sm font-semibold text-white shadow-sm hover:bg-aivelo-accent-hover"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>Create project</span>
        </button>
      </div>

      <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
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
                    : 'border border-aivelo-hairline bg-white text-aivelo-ink/75 hover:bg-aivelo-bg'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`rounded-md px-1.5 text-[10px] font-semibold ${
                    active ? 'bg-white/20 text-white' : 'bg-aivelo-bg text-aivelo-muted'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2.5">
          <div className="relative flex-1 md:flex-initial">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-aivelo-muted"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search projects..."
              aria-label="Search projects"
              className="w-full rounded-[10px] border border-aivelo-hairline bg-white py-2 pl-8 pr-3 text-xs text-aivelo-ink placeholder:text-aivelo-muted focus:border-aivelo-accent focus:outline-none focus:ring-2 focus:ring-aivelo-accent/15 md:w-56"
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

      {projectsQuery.isLoading ? (
        <LoadingState label="Loading your projects…" />
      ) : projectsQuery.isError ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 px-6 py-8 text-center">
          <p className="text-sm font-semibold text-red-700">Could not load your projects.</p>
          <p className="mt-1 text-xs text-red-600">
            Make sure the API server is running and try again.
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
        <div className="rounded-2xl border border-dashed border-aivelo-active-border bg-white px-6 py-16 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-aivelo-lavender text-aivelo-primary">
            <FolderPlus className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-aivelo-ink">No projects yet</h2>
          <p className="mx-auto mt-1 max-w-sm text-xs text-aivelo-muted">
            Start with a topic like “How Binary Search Works” or “Why Do We Have Seasons?”.
          </p>
          <button
            type="button"
            onClick={() => {
              setMutationError(null);
              setCreateOpen(true);
            }}
            className="mt-5 inline-flex items-center gap-1.5 rounded-[10px] bg-aivelo-accent px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-aivelo-accent-hover"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Create your first project</span>
          </button>
        </div>
      ) : filteredProjects.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-aivelo-active-border bg-white px-6 py-12 text-center">
          <p className="text-sm font-medium text-aivelo-ink">No matching projects found</p>
          <p className="mt-1 text-xs text-aivelo-muted">
            Try clearing your search or switching status filters.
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

      <CreateProjectModal
        open={createOpen}
        isSubmitting={createMutation.isPending}
        errorMessage={mutationError}
        onClose={() => {
          setMutationError(null);
          setCreateOpen(false);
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
