import type { NextFunction, Request, Response } from 'express';
import type { ApiErrorResponse } from '@aivelo/shared';
import type { Logger } from '@aivelo/logger';
import { ZodError } from 'zod';
import { apiEnv } from '../config/env.js';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function createErrorHandler(logger: Logger) {
  return (err: unknown, _req: Request, res: Response, _next: NextFunction): void => {
    const requestId = typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined;

    if (err instanceof AppError) {
      const payload: ApiErrorResponse = {
        error: {
          code: err.code,
          message: err.message,
          requestId,
          details: err.details,
        },
      };
      res.status(err.statusCode).json(payload);
      return;
    }

    if (
      err instanceof ZodError ||
      (err instanceof Error && err.name === 'ZodError' && typeof (err as ZodError).flatten === 'function')
    ) {
      const payload: ApiErrorResponse = {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request validation failed.',
          requestId,
          details: (err as ZodError).flatten(),
        },
      };
      res.status(400).json(payload);
      return;
    }

    logger.error({ err, requestId }, 'Unhandled API error');

    const isProd = apiEnv.NODE_ENV === 'production';
    const payload: ApiErrorResponse = {
      error: {
        code: 'INTERNAL_ERROR',
        message: isProd
          ? 'An unexpected error occurred.'
          : err instanceof Error
            ? err.message
            : 'An unexpected error occurred.',
        requestId,
      },
    };
    res.status(500).json(payload);
  };
}
