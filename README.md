# Aivelo

AI-powered educational explainer video generation SaaS (9:16, 1080x1920, 30 FPS MP4).

## Monorepo Structure

- `apps/web` — React + TypeScript + Parcel + Tailwind CSS frontend
- `apps/api` — Node.js + Express + TypeScript modular monolith API (`/api/v1`)
- `apps/worker` — Independent background job worker process
- `apps/renderer` — Remotion programmatic video renderer
- `packages/shared` — Shared types, enums, constants, and Zod schemas
- `packages/config` — Shared TypeScript, ESLint, and Prettier configurations
- `packages/logger` — Structured Pino logger with secret redaction

## Quick Start

```bash
pnpm install
pnpm build
pnpm dev:api
pnpm dev:web
```

See `docs/development/local-setup.md` for full setup instructions.
