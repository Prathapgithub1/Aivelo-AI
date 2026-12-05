import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { API_CONFIG } from '@aivelo/shared';

export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.header(API_CONFIG.REQUEST_ID_HEADER);
  const requestId = incoming && incoming.trim().length > 0 ? incoming : randomUUID();

  res.locals.requestId = requestId;
  res.setHeader(API_CONFIG.REQUEST_ID_HEADER, requestId);
  next();
}
