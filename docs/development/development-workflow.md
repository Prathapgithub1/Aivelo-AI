# Development Workflow

- `pnpm typecheck`: Runs TypeScript type checking across all workspace packages.
- `pnpm lint`: Runs ESLint flat config across the repository.
- `pnpm format:check` / `pnpm format`: Checks or applies Prettier formatting.
- `pnpm test`: Runs Vitest suites across all packages.
- `pnpm build`: Builds `packages/*` first, then `apps/*`.
