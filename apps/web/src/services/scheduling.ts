import type {
  CreateScheduleInput,
  ScheduleDto,
  ScheduleListResponse,
  ScheduleResponse,
  ScheduleStatus,
  UpdateScheduleInput,
} from '@aivelo/shared';
import { apiClient } from '@/lib/api-client';

export async function createSchedule(
  projectId: string,
  input: CreateScheduleInput,
  idempotencyKey?: string,
): Promise<ScheduleDto> {
  const response = await apiClient.post<ScheduleResponse>(
    `/projects/${encodeURIComponent(projectId)}/schedules`,
    input,
    {
      headers: {
        'Idempotency-Key': idempotencyKey ?? `sched_${crypto.randomUUID()}`,
      },
    },
  );
  return response.data.data;
}

export async function listSchedules(status?: ScheduleStatus): Promise<ScheduleDto[]> {
  const response = await apiClient.get<ScheduleListResponse>('/schedules', {
    params: status ? { status } : undefined,
  });
  return response.data.data;
}

export async function listProjectSchedules(projectId: string): Promise<ScheduleDto[]> {
  const response = await apiClient.get<ScheduleListResponse>(
    `/projects/${encodeURIComponent(projectId)}/schedules`,
  );
  return response.data.data;
}

export async function getSchedule(scheduleId: string): Promise<ScheduleDto> {
  const response = await apiClient.get<ScheduleResponse>(
    `/schedules/${encodeURIComponent(scheduleId)}`,
  );
  return response.data.data;
}

export async function updateSchedule(
  scheduleId: string,
  input: UpdateScheduleInput,
): Promise<ScheduleDto> {
  const response = await apiClient.patch<ScheduleResponse>(
    `/schedules/${encodeURIComponent(scheduleId)}`,
    input,
  );
  return response.data.data;
}

export async function cancelSchedule(scheduleId: string): Promise<ScheduleDto> {
  const response = await apiClient.delete<ScheduleResponse>(
    `/schedules/${encodeURIComponent(scheduleId)}`,
  );
  return response.data.data;
}
