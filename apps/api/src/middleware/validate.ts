import type { NextFunction, Request, Response } from 'express';
import { AppError } from './error-handler.js';

/**
 * Minimal structural schema interface so validation works cleanly across workspace
 * packages without triggering cross-instance ZodTypeAny checks or instanceof mismatches.
 */
export interface SafeParseSchema {
  safeParse(
    input: unknown,
  ):
    | { success: true; data: unknown }
    | { success: false; error: { flatten(): unknown } };
}

export function validateBody(schema: SafeParseSchema) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      next(
        new AppError(400, 'VALIDATION_ERROR', 'Request validation failed.', result.error.flatten()),
      );
      return;
    }
    req.body = result.data;
    next();
  };
}

export function validateParams(schema: SafeParseSchema) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.params);
    if (!result.success) {
      next(
        new AppError(400, 'VALIDATION_ERROR', 'Request validation failed.', result.error.flatten()),
      );
      return;
    }
    req.params = result.data as Request['params'];
    next();
  };
}

export function validateQuery(schema: SafeParseSchema) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.query);
    if (!result.success) {
      next(
        new AppError(400, 'VALIDATION_ERROR', 'Request validation failed.', result.error.flatten()),
      );
      return;
    }
    req.query = result.data as Request['query'];
    next();
  };
}
