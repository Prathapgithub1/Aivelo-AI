import type { ProjectStatus } from '@aivelo/shared';

// Projects module boundary: owner-scoped educational video projects.
export interface ProjectSummary {
  id: string;
  ownerId: string;
  title: string;
  status: ProjectStatus;
  createdAt: string;
  updatedAt: string;
}
