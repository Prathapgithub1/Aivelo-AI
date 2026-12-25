import type {
  AssetAccessDto,
  AssetAccessResponse,
  VideoDownloadDto,
  VideoDownloadResponse,
  VideoVersionDto,
  VideoVersionListResponse,
  VideoVersionResponse,
} from '@aivelo/shared';
import { apiClient } from '@/lib/api-client';

export async function listProjectVideos(projectId: string): Promise<VideoVersionDto[]> {
  const response = await apiClient.get<VideoVersionListResponse>(`/projects/${projectId}/videos`);
  return response.data.data;
}

export async function getVideoVersion(
  projectId: string,
  videoVersionId: string,
): Promise<VideoVersionDto> {
  const response = await apiClient.get<VideoVersionResponse>(
    `/projects/${projectId}/videos/${videoVersionId}`,
  );
  return response.data.data;
}

export async function approveVideoVersion(
  projectId: string,
  videoVersionId: string,
): Promise<VideoVersionDto> {
  const response = await apiClient.post<VideoVersionResponse>(
    `/projects/${projectId}/videos/${videoVersionId}/approval`,
    { approved: true },
  );
  return response.data.data;
}

export async function getVideoDownloadUrl(
  projectId: string,
  videoVersionId: string,
): Promise<VideoDownloadDto> {
  const response = await apiClient.get<VideoDownloadResponse>(
    `/projects/${projectId}/videos/${videoVersionId}/download`,
  );
  return response.data.data;
}

export async function getAssetAccessUrl(assetId: string): Promise<AssetAccessDto> {
  const response = await apiClient.get<AssetAccessResponse>(`/assets/${assetId}/access`);
  return response.data.data;
}
