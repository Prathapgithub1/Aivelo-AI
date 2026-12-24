# Aivelo — Project Status

> **Last updated:** 2026-12-24  
> **Release target:** Internal V1 (Founder & approved team members only)  
> **Core flow:** `Idea → Storyboard → Video → Publish / Schedule`

---

## Feature Roadmap Overview

| # | Feature | Phase | Status |
|---|---|---|---|
| **01** | Local Setup & Monorepo Foundation | Setup | ✅ Done |
| **02** | MongoDB Atlas Connection & Health API | Setup | ✅ Done |
| **03** | Authentication & Access Control (Better Auth) | Phase 1 | ✅ Done |
| **04** | Brand Identity, Sign-In UI & Creative Studio Dashboard | Phase 1 | ✅ Done *(UI)* |
| **05** | Shared Contracts, API Envelopes & Env Cleanup | Phase 1 | ✅ Done *(env key note)* |
| **06** | User Preferences & Voice Presets | Phase 1 | ✅ Done *(audition pending)* |
| **07** | Projects CRUD & Live Dashboard Integration | Phase 1 | ✅ Done |
| **08** | Gemini Brainstorming & Idea Screen | Phase 1 | ⬜ **Next** |
| **09** | Storyboard Editor, Versioning & Approval | Phase 1 | ⬜ Pending |
| **10** | Durable Background Jobs & Worker System | Phase 1 | ⬜ Pending |
| **11** | Deepgram TTS Narration, STT Timing & Captions | Phase 1 | ⬜ Pending |
| **12** | Remotion Video Renderer & Output Validation | Phase 1 | ⬜ Pending |
| **13** | Private AWS S3 Storage, Video Preview & Download | Phase 1 | ⬜ Pending |
| **14** | CI/CD, AWS Benchmarking & Phase 1 Deployment | Phase 1 | ⬜ Pending |
| **15** | Instagram OAuth Connection & Token Security | Phase 2 | ⬜ Pending |
| **16** | Immediate Instagram Publishing & Reconciliation | Phase 2 | ⬜ Pending |
| **17** | Post Scheduling, Atomic Cancel/Claim & UI | Phase 2 | ⬜ Pending |
| **18** | Internal V1 Verification & Release Sign-Off | Phase 3 | ⬜ Pending |

**Progress:** `7 / 18` features completed (`39%`)

---

## Completed Features

### Feature 01 — Local Setup & Monorepo Foundation `✅ Done`
- [x] `pnpm` workspace (`apps/web`, `apps/api`, `apps/worker`, `apps/renderer`, `packages/shared`, `packages/logger`, `packages/config`)
- [x] TypeScript, ESLint, Prettier, Vitest, and GitHub Actions CI skeleton configured
- [x] Parcel 2 + React 18 + Tailwind CSS setup for `apps/web`
- [x] Initial modular monolith structure and Remotion smoke-test scaffold

### Feature 02 — MongoDB Atlas Connection & Health API `✅ Done`
- [x] Connected `@aivelo/api` to MongoDB Atlas (`aivelo` database) using `MONGODB_URI`
- [x] Verified `db.command({ ping: 1 })` returns `{ ok: 1 }`
- [x] Added guarded Windows loopback DNS fallback in [database.ts](apps/api/src/config/database.ts)
- [x] Gated Express server startup on successful database connection
- [x] Verified `GET /api/v1/health` returns `status: "ok"` and `checks.database: "connected"`

### Feature 03 — Authentication & Access Control (Better Auth) `✅ Done`
- [x] Configured `better-auth@1.7.29` with `mongodbAdapter` on `aivelo` (`user`, `account`, `session`, `verification`)
- [x] Disabled public signup (`disableSignUp: true`) — internal access only
- [x] Added 4-layer fail-closed `AIVELO_ALLOWED_EMAILS` allowlist enforcement
- [x] Built internal user provisioning script ([provision-user.ts](apps/api/src/scripts/provision-user.ts)) and provisioned founder account
- [x] Added `HttpOnly`, `SameSite=Lax`, `Secure` (prod) cookie sessions with `cookieCache: false`, strict `Origin`/CORS guard, rate limiting, and `set-cookie` log redaction
- [x] Built `requireAuth` middleware ([require-auth.ts](apps/api/src/middleware/require-auth.ts)) and `GET /api/v1/me` ([me.route.ts](apps/api/src/routes/me.route.ts))
- [x] Verified tests (`13/13` API, `3/3` web), builds, and documented in [docs/AUTHENTICATION.md](docs/AUTHENTICATION.md)

### Feature 04 — Brand Identity, Sign-In UI & Creative Studio Dashboard `✅ Done (UI)`
- [x] Built light Aivelo geometric emblem & favicon ([favicon.svg](apps/web/public/favicon.svg), [AiveloLogo.tsx](apps/web/src/components/ui/AiveloLogo.tsx))
- [x] Built split-screen Sign-In page (`Work email`, password toggle, Zod validation, safe errors, no public signup) and `ProtectedRoute`
- [x] Applied Stitch `Aivelo Video Engine` tokens (`Plus Jakarta Sans`, `#F7F6F2`, `#FFFFFF`, `#202033`, `#7167F5`, `#EEECFF`)
- [x] Built Creative Studio sidebar shell, top bar, hero banner, honest Phase 2 Instagram placeholder card, working search/sort/filter pills, and 6 preview cards
- [x] Verified Parcel 2 production build, TypeScript checks, and tests (`3/3`)

---

## Remaining Features (Build Order)

### Feature 05 — Shared Contracts, API Envelopes & Env Cleanup `✅ Done (env key note)`
- [x] Aligned shared enums in [enums/index.ts](packages/shared/src/enums/index.ts) with `Aivelo_OpenAPI_v1.0.yaml` (`ProjectStatus`, `StoryboardStatus`, `OperationType`, `OperationStatus`, `GenerationJobStatus`, 5 `GenerationStage` values, `VideoStatus`, `VisualPattern` in `SCREAMING_SNAKE_CASE`, `AssetType`, `AssetStatus`, `InstagramConnectionStatus`, `PublishIntentStatus`, `ScheduleStatus`, `API_ERROR_CODES`)
- [x] Added standardized API envelope helpers (`sendData`, `sendList`) in [api-response.ts](apps/api/src/utils/api-response.ts) and updated `error-handler.ts` to emit `INTERNAL_ERROR`
- [x] Added `IdempotencyService`, canonical SHA-256 request hashing, `requireIdempotencyKey`, and `idempotencyRecords` unique + TTL indexes ([idempotency/index.ts](apps/api/src/modules/idempotency/index.ts))
- [x] Added append-only `recordOperationEvent` writer and `operationEvents` indexes ([operation-events.ts](apps/api/src/modules/operations/operation-events.ts))
- [x] Added optional `DEEPGRAM_TTS_MODEL`, `DEEPGRAM_STT_MODEL`, `DEEPGRAM_VOICE_ID_INDIAN_MALE`, `DEEPGRAM_VOICE_ID_INDIAN_FEMALE` to `env.ts` & `apps/api/.env.example`
- [ ] *Manual:* Rename `Deepgram_API_KEY` → `DEEPGRAM_API_KEY` in `.env` and confirm whether `ELEVENLABS_*` keys should be removed; smoke-test Gemini key/model

### Feature 06 — User Preferences & Voice Presets `✅ Done (audition pending)`
- [x] Implemented `PATCH /api/v1/me/preferences` ([me.route.ts](apps/api/src/routes/me.route.ts)) validating curated preset IDs & IANA timezones (`Asia/Kolkata` fallback), persisting directly on Better Auth's `user` collection
- [x] Implemented `GET /api/v1/voice-presets` & `GET /api/v1/voice-presets/:presetId/preview` ([voices.routes.ts](apps/api/src/modules/preferences/voices.routes.ts)) returning only the 2 Indian English presets with zero provider ID leakage
- [x] Built Settings page (`/settings`) in [SettingsPage.tsx](apps/web/src/features/settings/pages/SettingsPage.tsx) with account summary, voice cards, timezone picker + browser helper, save feedback, Instagram Phase 2 card, and sign out
- [ ] *Manual:* Audition and set verified `DEEPGRAM_VOICE_ID_INDIAN_MALE` / `FEMALE` in `.env` before enabling live audio preview samples

### Feature 07 — Projects CRUD & Live Dashboard Integration `✅ Done`
- [x] Added MongoDB `$jsonSchema` validator and owner-scoped indexes for `projects` ([projects.indexes.ts](apps/api/src/modules/projects/projects.indexes.ts))
- [x] Implemented owner-scoped endpoints (returning `404 RESOURCE_NOT_FOUND` for inaccessible/invalid IDs):
  - `POST /api/v1/projects` (`201 Created`, `.strict()` rejects spoofed `ownerId`)
  - `GET /api/v1/projects` (cursor pagination + status filter)
  - `GET /api/v1/projects/:projectId`
  - `PATCH /api/v1/projects/:projectId` (rename)
  - `DELETE /api/v1/projects/:projectId` (`202 Accepted` soft-delete revoking immediate access)
- [x] Connected `DashboardPage` and `/projects` page ([ProjectsPage.tsx](apps/web/src/features/projects/pages/ProjectsPage.tsx)) to real API via TanStack Query (removed preview cards)
- [x] Added Create, Rename, Delete confirmation modals and empty state in `apps/web`
- [x] Added backend integration & cross-user isolation tests ([projects.test.ts](apps/api/tests/projects.test.ts)) and frontend CRUD tests ([App.test.tsx](apps/web/src/App.test.tsx))

### Feature 08 — Gemini Brainstorming & Idea Screen `⬜ Pending`
- [ ] Implement server-side Gemini provider adapter with timeouts, bounded retries, and strict Zod validation (treat notes as untrusted data)
- [ ] Create `conversations`, `conversationMessages`, and `operations` MongoDB collections & indexes
- [ ] Implement `POST /api/v1/projects/{projectId}/brainstorms` (`202 Accepted`, 3–5 suggestions)
- [ ] Implement `GET /api/v1/operations/{operationId}` (owner-scoped async polling)
- [ ] Build Step 1 — Idea & Voice screen (`/create` & `/projects/:projectId/notes`) with topic (2,000 chars), notes (20,000 chars), audience context, voice preview selector, and optional brainstorm panel

### Feature 09 — Storyboard Editor, Versioning & Approval `⬜ Pending`
- [ ] Define strict structured storyboard Zod schema (6–10 scenes target, 8 supported `VisualPattern` types, stable `sceneId`, `animationCues`, no executable code)
- [ ] Create `storyboardVersions` collection & unique `(projectId, version)` index (immutable once `APPROVED`)
- [ ] Implement storyboard endpoints:
  - `POST /api/v1/projects/{projectId}/storyboards` (`202 Accepted`, `Idempotency-Key`)
  - `GET /api/v1/projects/{projectId}/storyboards`
  - `GET /api/v1/projects/{projectId}/storyboards/{versionId}`
  - `PATCH /api/v1/projects/{projectId}/storyboards/{versionId}/draft` (draft only, `409` if approved/stale)
  - `POST /api/v1/projects/{projectId}/storyboards/{versionId}/revisions` (new draft version, never mutates base)
  - `POST /api/v1/projects/{projectId}/storyboards/{versionId}/approval` (atomic immutable lock)
- [ ] Build Step 2 — Combined Storyboard Review & Revision screen (`/projects/:projectId/storyboard`) with 1s debounced autosave, scene cards, revision chat, and `Approve & generate video`

### Feature 10 — Durable Background Jobs & Worker System `⬜ Pending`
- [ ] Select and implement concrete `JobDispatcher` / `JobConsumer` (replacing `NoopJobDispatcher` & `PlaceholderJobConsumer`)
- [ ] Create `generationJobs` collection with partial unique active-job guard & atomic `projects.activeGenerationJobId` claim
- [ ] Implement worker leases, claim IDs, heartbeat recovery, retry classification, and stage checkpoints
- [ ] Implement job endpoints:
  - `POST /api/v1/projects/{projectId}/generation-jobs` (`202 Accepted`, `Idempotency-Key`, 1 active pipeline per project)
  - `GET /api/v1/generation-jobs/{jobId}`
  - `POST /api/v1/generation-jobs/{jobId}/cancel` (cooperative `CANCEL_REQUESTED → CANCELLED`)
  - `POST /api/v1/generation-jobs/{jobId}/retry` (safe retryable failures only)
  - `POST /api/v1/internal/v1/jobs/{jobId}/events` (service-auth callback, replay protection)
- [ ] Build Step 3A — Generation Progress screen (`/projects/:projectId/generation`) showing the 5 real stages (no fake percentages), browser-close resume, cancel & retry

### Feature 11 — Deepgram TTS Narration, STT Timing & Captions `⬜ Pending`
- [ ] Implement `PREPARING_SCENES` stage processor (validated scene manifest)
- [ ] Implement Deepgram TTS adapter (`CREATING_NARRATION`) with verified Indian English voices, keeping script separate from pronunciation normalization
- [ ] Implement Deepgram STT adapter (`TIMING_CAPTIONS`) extracting word-level start/end timestamps from generated TTS audio
- [ ] Implement transcript-to-script reconciliation (acronyms, names, numbers, technical terms)
- [ ] Build caption grouping formatter (max 2 lines, safe margins, display corrections separated from narration)
- [ ] Build timeline builder combining measured audio, word timings, transitions & animation cues (target 60–90s inclusive)

### Feature 12 — Remotion Video Renderer & Output Validation `⬜ Pending`
- [ ] Build minimal editorial visual system tokens in `apps/renderer` (phone-size readability, reserved caption zone)
- [ ] Implement all 8 motion-graphics patterns: `TITLE_HOOK`, `LABELED_DIAGRAM`, `PROCESS_FLOW`, `COMPARISON`, `TIMELINE`, `CHART`, `STEP_SEQUENCE`, `TAKEAWAY`
- [ ] Implement main explainer composition syncing narration, animations, transitions & `CaptionLayer`
- [ ] Integrate headless Remotion rendering (`RENDERING_VIDEO`) producing 1080×1920 @ 30 FPS MP4 (H.264/AAC) + thumbnail
- [ ] Implement output validator (`VALIDATING_OUTPUT`): integrity, codec, 1080×1920, 30 FPS, 60–90s duration, audio & caption bounds
- [ ] Implement revision classification & artifact reuse (never overwrite latest good video on failure)
- [ ] Produce 3 prototype videos (process, comparison, abstract) to validate ~200 ms sync & render latency

### Feature 13 — Private AWS S3 Storage, Video Preview & Download `⬜ Pending`
- [ ] Create `assets` and `videoVersions` MongoDB collections & indexes (metadata/object keys only, zero binaries in MongoDB)
- [ ] Implement private AWS S3 adapter (owner/project/version-scoped keys, SHA-256 checksums, short-lived signed URLs)
- [ ] Implement video & asset endpoints:
  - `GET /api/v1/projects/{projectId}/videos`
  - `GET /api/v1/projects/{projectId}/videos/{videoVersionId}`
  - `POST /api/v1/projects/{projectId}/videos/{videoVersionId}/approval` (validated outputs only)
  - `GET /api/v1/projects/{projectId}/videos/{videoVersionId}/download` (no Instagram required)
  - `GET /api/v1/assets/{assetId}/access`
- [ ] Implement missing-media regeneration path (creates new reviewable version)
- [ ] Build Step 3B — Video Preview, Revision & Export screen (`/projects/:projectId/preview`) with HTML5 player, captions, `Approve video`, and `Download MP4`

### Feature 14 — CI/CD, AWS Benchmarking & Phase 1 Deployment `⬜ Pending`
- [ ] Generate Swagger UI from `Aivelo_OpenAPI_v1.0.yaml` and keep Postman collection aligned
- [ ] Update GitHub Actions CI (build, typecheck, lint, format check, unit/integration tests, OpenAPI check)
- [ ] Benchmark Remotion render latency & memory on AWS-hosted compute (median & p95)
- [ ] Finalize AWS compute, queue, private S3, networking & secrets topology
- [ ] Deploy internal Phase 1 environment and verify background jobs survive browser closure

### Feature 15 — Instagram OAuth Connection & Token Security *(Phase 2)* `⬜ Pending`
- [ ] Configure Meta developer app, callback URLs, permissions & eligible test accounts
- [ ] Create `oauthStates` (TTL) and `instagramConnections` (unique owner + partial unique connected IG account) collections
- [ ] Implement token encryption at rest (key outside MongoDB) & Meta adapter
- [ ] Implement `POST /integrations/instagram/connections`, `GET /integrations/instagram/callback`, `GET /integrations/instagram/connection`, `DELETE /integrations/instagram/connection`
- [ ] Build Instagram connection & disconnect confirmation UI (warning about pending schedules)

### Feature 16 — Immediate Instagram Publishing & Reconciliation *(Phase 2)* `⬜ Pending`
- [ ] Create `publishIntents` collection with immutable payload (`videoVersionId`, asset hash, destination, caption)
- [ ] Implement `POST /api/v1/projects/{projectId}/publish-intents` (`202 Accepted`, `Idempotency-Key`) and `GET /api/v1/publish-intents/{publishIntentId}`
- [ ] Implement publishing worker (media ingestion URL, container polling, publish confirmation)
- [ ] Implement `OUTCOME_UNKNOWN` guard (no blind retries) and `POST /api/v1/internal/v1/publish-intents/{publishIntentId}/reconcile`
- [ ] Build Step 4 — Publish screen with confirmation modal, live status, permalink & token-expiry reconnect prompt

### Feature 17 — Post Scheduling, Atomic Cancel/Claim & UI *(Phase 2)* `⬜ Pending`
- [ ] Create `schedules` collection (UTC `scheduledAt` + IANA `timezone`, due-worker index)
- [ ] Implement `POST /projects/{projectId}/schedules`, `GET /schedules`, `GET /schedules/{scheduleId}`, `PATCH /schedules/{scheduleId}` (pre-claim only), `DELETE /schedules/{scheduleId}` (atomic cancel)
- [ ] Implement due-schedule atomic worker claim, missed-window recovery policy (proposed 15 min), and pause-on-expiry
- [ ] Build Schedule modal, `/scheduled` page, and live Phase 2 dashboard filters/derived status priority

### Feature 18 — Internal V1 Verification & Release Sign-Off *(Phase 3)* `⬜ Pending`
- [ ] Evaluate 20+ representative topics across both Indian English voice presets (target ≥ 80% usable in ≤ 2 revisions, ≥ 95% generation success, ≤ 10 min median hands-on time, 60–90s duration)
- [ ] Run two-user isolation & negative authorization suite across every resource & media URL
- [ ] Run security/secret-leak audit (allowlist, session expiry, OAuth state, signed URL expiry, prompt injection)
- [ ] Run worker restart, retry, failure-injection, cancellation & immutability tests
- [ ] Run publishing reconciliation, scheduling timezone/DST & atomic cancel-vs-claim race tests
- [ ] Complete accessibility/mobile QA, founder/team end-to-end runs, and internal V1 sign-off

---

## Out of Scope for Internal V1

- Public registration, organizations, team roles, shared workspaces, shared Instagram accounts
- Billing, subscriptions, credits, API cost dashboards, analytics suite, brand/theme editors
- Full timeline editor, PDF/video uploads, open-web scraping, Hindi/Hinglish/multilingual output
- Voice cloning, AI avatars, background music, other social platforms, Stories/carousels, bulk publishing
- Dedicated backup/restore or disaster recovery system

---

## Update Log

| Date | Update |
|---|---|
| 2026-12-05 | Completed **Feature 01** (Local monorepo setup & tooling). |
| 2026-12-22 | Completed **Feature 02** (MongoDB Atlas connection, ping `{ ok: 1 }`, DNS fallback, `/api/v1/health`). |
| 2026-12-23 | Completed **Feature 03** (Better Auth + allowlist + `/api/v1/me` + provisioning + tests + docs) and **Feature 04** (Brand icon/favicon + Sign-In UI + Creative Studio Dashboard UI). Pushed to `origin/dev` (`138526e`). |
| 2026-12-24 | Completed **Feature 05** (aligned enums/constants/schemas, envelope helpers, `INTERNAL_ERROR`, `IdempotencyService`, `operationEvents`) and **Feature 06** (`PATCH /api/v1/me/preferences`, `GET /api/v1/voice-presets` & `/preview`, `/settings` UI). Verified shared (`2/2`), renderer typecheck, API (`24/24`), web (`6/6`), and Parcel build. Next: **Feature 08**. |
| 2026-12-24 | Completed **Feature 07** (Projects CRUD backend + MongoDB indexes/validator + live `DashboardPage` & `ProjectsPage` + Create/Rename/Delete modals + API/web tests). Fixed cross-package `ZodError` handling and cleared stale `.parcel-cache`. |
| 2026-12-24 | Reorganized `PROJECT_STATUS.md` into clean sequential Feature 01–18 roadmap. Next: **Feature 05**. |
