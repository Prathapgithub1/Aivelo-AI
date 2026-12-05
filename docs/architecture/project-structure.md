# Project Structure

```text
apps/
  web/       # React + Parcel frontend
  api/       # Express modular monolith API
  worker/    # Independent background worker
  renderer/  # Remotion video compositions & patterns
packages/
  shared/    # Shared types, enums, constants, Zod schemas
  config/    # Shared TypeScript, ESLint, Prettier configs
  logger/    # Shared Pino structured logger
docs/        # Architecture, API, database, development, deployment docs
```

## Shared Packages Usage

- `@aivelo/shared` is imported by `web`, `api`, `worker`, and `renderer`. Keep it free of Node-only or backend-only dependencies.
- `@aivelo/logger` is imported by `api` and `worker` for structured JSON logging with automatic secret redaction.
- `@aivelo/config` provides base `tsconfig` presets extended by each workspace package.
