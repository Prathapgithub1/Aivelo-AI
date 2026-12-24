import type {
  CreateProjectInput,
  DeleteProjectResponse,
  ProjectDashboardStatus,
  ProjectDto,
  ProjectListResponse,
  ProjectResponse,
  UpdateProjectInput,
} from '@aivelo/shared';
import { apiClient } from '@/lib/api-client';

export interface ListProjectsOptions {
  limit?: number;
  cursor?: string;
  status?: ProjectDashboardStatus;
}

export async function listProjects(options: ListProjectsOptions = {}): Promise<ProjectListResponse> {
  const response = await apiClient.get<ProjectListResponse>('/projects', {
    params: {
      limit: options.limit ?? 50,
      ...(options.cursor ? { cursor: options.cursor } : {}),
      ...(options.status ? { status: options.status } : {}),
    },
  });
  return response.data;
}

export async function getProject(projectId: string): Promise<ProjectDto> {
  const response = await apiClient.get<ProjectResponse>(`/projects/${projectId}`);
  return response.data.data;
}

export async function createProject(input: CreateProjectInput): Promise<ProjectDto> {
  const response = await apiClient.post<ProjectResponse>('/projects', input);
  return response.data.data;
}

export async function updateProject(
  projectId: string,
  input: UpdateProjectInput,
): Promise<ProjectDto> {
  const response = await apiClient.patch<ProjectResponse>(`/projects/${projectId}`, input);
  return response.data.data;
}

export async function deleteProject(
  projectId: string,
): Promise<DeleteProjectResponse['data']> {
  const response = await apiClient.delete<DeleteProjectResponse>(`/projects/${projectId}`);
  return response.data.data;
}
