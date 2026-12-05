# Aivelo — AI Agent Work Log & Project Guardrails

This file tracks all engineering work, architectural rules, and AI-assisted changes made in the Aivelo repository so every session stays aligned with the project specifications in `documents/`.

---

## 1. Repository & Git Workflow

- **Remote:** `https://github.com/Prathapgithub1/Aivelo-AI.git`
- **Branching Rule:**
  - All active development and commits happen on the `dev` branch (`origin/dev`).
  - Only verified, working milestones are merged and pushed to `main`.
- **Secrets Rule:** Never commit `.env` files, API keys, database URIs, or credentials. Only `.env.example` templates are tracked.

---

## 2. Non-Negotiable Architecture Rules (from `documents/`)

1. **Product Scope (Internal V1 — Phase 1: Idea to Export):**
   - 60–90s vertical `9:16` (`1080×1920`, 30 FPS) MP4 educational explainers in English with 2 curated Indian English (male/female) voice presets and 8 minimal editorial motion-graphics patterns.
   - **Phase 2 (Instagram OAuth, publishing, scheduling)** is excluded from Phase 1.
2. **Frontend Stack:** React 18 + TypeScript + **Parcel 2** (never Vite) + Tailwind CSS + React Router v6 + TanStack Query + Axios + React Hook Form + Zod (`3.24.2`).
3. **Backend Stack:** Modular monolith in Node.js + Express + TypeScript (`/api/v1`), MongoDB + Mongoose, Better Auth, Pino + Pino HTTP, Helmet, CORS, Zod. No premature microservices.
4. **Auth & Ownership:** Better Auth owns authentication, sessions, and cookies. Access is restricted to approved emails. Always derive `ownerId` from the server-side session; never trust client-supplied `ownerId`. Return `404 RESOURCE_NOT_FOUND` for inaccessible IDs.
5. **State & Immutability:**
   - `Project` is a container (`activeDraftStoryboardVersionId`, `latestSuccessfulVideoVersionId`, `activeGenerationJobId`, `archivedAt`), not a single global lifecycle enum.
   - Approved `storyboardVersions` and approved `videoVersions` are immutable; revisions create new draft versions.
   - Failed renders never overwrite or delete the latest valid video.
   - Long-running operations return `202 Accepted` and execute independently of browser close/refresh/sign-out.
6. **Media Storage:** Large binaries live in private AWS object storage accessed via short-lived authorized URLs; MongoDB stores metadata and object references only.
7. **Open Decisions (Do Not Invent Prematurely):**
   - Durable queue technology (currently abstracted behind `JobDispatcher` / `JobConsumer`)
   - Final AWS compute/storage topology
   - Final Gemini model IDs and Deepgram voice/model IDs

---

## 3. Work Completed Log

### 2026-12-05 — Initial Monorepo Setup & Verification

- **Monorepo & Tooling:**
  - Configured `pnpm` (v12.26.0 via Corepack), `pnpm-workspace.yaml`, `tsconfig.base.json`, `eslint.config.js`, `.prettierrc`, `.gitignore`, `.npmrc`, and `.github/workflows/ci.yml`.
- **Shared Packages:**
  - `packages/config`: Shared TypeScript (`base.json`, `node.json`, `react.json`), ESLint, and Prettier presets.
  - `packages/shared`: `VIDEO_SPECS`, `API_CONFIG`, enums (`ProjectStatus`, `OperationStatus`, `GenerationStage`, `VisualPattern`), Zod schemas, and shared TypeScript types.
  - `packages/logger`: Structured Pino logger (`createLogger`) with automatic redaction of tokens, passwords, secrets, API keys, and cookies.
- **Applications:**
  - `apps/web`: React + TypeScript + Parcel 2 + Tailwind CSS (`#F7F6F2`, `#FFFFFF`, `#202033`, `#7167F5`, `#EEECFF`), React Router v6, TanStack Query, Axios `apiClient`, `ErrorBoundary`, `LoadingState`, `NotFoundPage`, and route placeholders for all 8 screens.
  - `apps/api`: Express modular monolith (`/api/v1`), Helmet, CORS, Pino HTTP, `x-request-id` middleware, Zod validation, centralized error handler, MongoDB connection boundary, `GET /api/v1/health`, Better Auth boundary, `JobDispatcher` abstraction, and module/provider boundaries (`gemini`, `deepgram`, `assets`, etc.).
  - `apps/worker`: Independent background worker process with `JobConsumer` abstraction and placeholder processor registry for all 8 pipeline stages.
  - `apps/renderer`: Remotion setup (`1080×1920`, 30 FPS) with `SmokeTestComposition`, `SceneContainer`, `CaptionLayer`, `FadeTransition`, and the 8 visual pattern modules.
- **Documentation:** Created `docs/` (`architecture/`, `api/`, `database/`, `development/`, `deployment/`).
- **Fixes & Verification:**
  - Added `@types/node` for Node packages, explicit `Router` type annotations in `apps/api`, `SmokeTestProps` type fix in `apps/renderer`, and pinned `zod` to `3.24.2` in `@aivelo/shared` and `@aivelo/web` to resolve Parcel 2 CJS/ESM interop.
  - Verified `pnpm build`, `pnpm typecheck`, `pnpm lint`, and `pnpm test` across all workspace packages and apps.
  - Initialized Git, created `dev` branch, and pushed initial structure to `origin/dev`.
