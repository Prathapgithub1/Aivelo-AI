import { z } from 'zod';
import { apiErrorResponseSchema, healthResponseSchema } from '../schemas/index.js';

export type HealthResponse = z.infer<typeof healthResponseSchema>;
export type ApiErrorResponse = z.infer<typeof apiErrorResponseSchema>;

export interface PaginationParams {
  page: number;
  limit: number;
}

export interface ApiSuccessResponse<T> {
  data: T;
  requestId?: string;
}
