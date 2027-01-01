import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import dotenv from 'dotenv';
import {
  getRenderJobProgress,
  renderExplainerVideo,
  type RenderServiceRequest,
  type RenderServiceResponse,
} from './render-service.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(currentDir, '../../../.env') });
dotenv.config({ path: path.resolve(currentDir, '../../.env'), override: true });

export interface RendererServerOptions {
  port?: number;
  workerSecret?: string;
  renderFn?: (
    input: RenderServiceRequest,
    signal?: AbortSignal,
  ) => Promise<RenderServiceResponse>;
}

function getEffectiveSecret(override?: string): string | null {
  const explicit = override?.trim() || process.env.WORKER_SERVICE_SECRET?.trim();
  if (explicit) return explicit;
  if (process.env.NODE_ENV === 'production') return null;
  const base = process.env.BETTER_AUTH_SECRET?.trim() || 'aivelo-local-dev-worker-secret';
  return crypto.createHash('sha256').update(`worker:${base}`).digest('hex');
}

function timingSafeMatch(expected: string, actual: string): boolean {
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(actual, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function readJsonBody<T>(req: http.IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as T;
}

export function createRendererServer(options: RendererServerOptions = {}): http.Server {
  const renderFn = options.renderFn ?? renderExplainerVideo;

  return http.createServer(async (req, res) => {
    const method = req.method ?? 'GET';
    const url = req.url ?? '/';

    if (method === 'GET' && url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok', service: '@aivelo/renderer' }));
      return;
    }

    if (method === 'GET' && url.startsWith('/render/') && url.endsWith('/progress')) {
      const parts = url.split('/');
      const jobId = parts[2] ? decodeURIComponent(parts[2]) : '';
      const progressPercent = jobId ? getRenderJobProgress(jobId) : null;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data: { jobId, progressPercent } }));
      return;
    }

    if (method === 'POST' && url === '/render') {
      const expected = getEffectiveSecret(options.workerSecret);
      const headerVal = req.headers['x-worker-secret'];
      const provided = typeof headerVal === 'string' ? headerVal.trim() : '';

      if (!expected || !provided || !timingSafeMatch(expected, provided)) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'UNAUTHENTICATED', message: 'Unauthorized' } }));
        return;
      }

      const controller = new AbortController();
      const onClose = () => {
        if (!res.writableFinished) controller.abort();
      };
      res.on('close', onClose);

      try {
        const body = await readJsonBody<RenderServiceRequest>(req);
        const result = await renderFn(body, controller.signal);
        if (!res.writableEnded) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ data: result }));
        }
      } catch (err) {
        if (!res.writableEnded) {
          const message = err instanceof Error ? err.message : 'Render failed';
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { code: 'RENDER_FAILED', message } }));
        }
      } finally {
        res.off('close', onClose);
      }
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Route not found' } }));
  });
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const port = Number(process.env.RENDERER_PORT || process.env.PORT || 5050);
  const server = createRendererServer({ port });
  server.listen(port, () => {
    console.info(`[renderer] @aivelo/renderer HTTP service listening on port ${port}`);
  });
}
