import type { Response } from 'express';
import type { ApiEnvelope, ApiListEnvelope, CursorPaginationMeta } from '@aivelo/shared';

export function getRequestId(res: Response): string | undefined {
  return typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined;
}

export function sendData<T>(res: Response, statusCode: number, data: T): void {
  const payload: ApiEnvelope<T> = {
    data,
    meta: {
      requestId: getRequestId(res),
    },
  };
  res.status(statusCode).json(payload);
}

export function sendList<T>(
  res: Response,
  data: T[],
  pagination: CursorPaginationMeta,
  statusCode = 200,
): void {
  const payload: ApiListEnvelope<T> = {
    data,
    meta: {
      requestId: getRequestId(res),
      pagination,
    },
  };
  res.status(statusCode).json(payload);
}
