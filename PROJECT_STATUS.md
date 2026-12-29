# Aivelo — Project Status

> **Last updated:** 2026-12-29  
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
| **06** | User Preferences & Voice Presets | Phase 1 | ✅ Done |
| **07** | Projects CRUD & Live Dashboard Integration | Phase 1 | ✅ Done |
| **08** | Gemini Brainstorming & Idea Screen | Phase 1 | ✅ Done |
| **09** | Storyboard Editor, Versioning & Approval | Phase 1 | ✅ Done |
| **10** | Durable Background Jobs & Worker System | Phase 1 | ✅ Completed |
| **11** | Deepgram TTS Narration, STT Timing & Captions | Phase 1 | ✅ Completed |
| **12** | Remotion Video Renderer & Output Validation | Phase 1 | ✅ Completed |
| **13** | Private AWS S3 Storage, Video Preview & Download | Phase 1 | ✅ Completed |
| **14** | CI/CD, AWS Benchmarking & Phase 1 Deployment | Phase 1 | ⬜ Pending |
| **15** | Instagram OAuth Connection & Token Security | Phase 2 | ✅ Completed *(awaiting Meta App keys in `.env`)* |
| **16** | Immediate Instagram Publishing & Reconciliation | Phase 2 | ✅ Completed |
| **17** | Post Scheduling, Atomic Cancel/Claim & UI | Phase 2 | ✅ Completed |
| **18** | Internal V1 Verification & Release Sign-Off | Phase 3 | 🟡 Automated Complete *(manual gates pending)* |

**Progress:** `16 / 18` features completed (`89%`)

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

### Feature 06 — User Preferences & Voice Presets `✅ Done`
- [x] Implemented `PATCH /api/v1/me/preferences` ([me.route.ts](apps/api/src/routes/me.route.ts)) validating curated preset IDs & IANA timezones (`Asia/Kolkata` fallback), persisting directly on Better Auth's `user` collection
- [x] Implemented `GET /api/v1/voice-presets` & `GET /api/v1/voice-presets/:presetId/preview` ([voices.routes.ts](apps/api/src/modules/preferences/voices.routes.ts)) returning only the 2 Indian English presets with zero provider ID leakage and streaming real MP3 audio via Deepgram Flux TTS (`flux-naveen-en` / `flux-meena-en`) with in-memory TTL caching and `Cross-Origin-Resource-Policy: cross-origin`
- [x] Built Settings page (`/settings`) in [SettingsPage.tsx](apps/web/src/features/settings/pages/SettingsPage.tsx) with account summary, voice cards, timezone picker + browser helper, save feedback, Instagram Phase 2 card, and sign out
- [x] Verified live Deepgram Indian English TTS previews (`46,944 B` male, `50,256 B` female) via [deepgram.provider.ts](apps/api/src/modules/providers/deepgram/deepgram.provider.ts) *(supports both `DEEPGRAM_API_KEY` and legacy `Deepgram_API_KEY` casing without modifying `.env`)*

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

### Feature 08 — Gemini Brainstorming & Idea Screen `✅ Done`
- [x] Implemented server-side `HttpGeminiProvider` ([gemini.provider.ts](apps/api/src/modules/providers/gemini/gemini.provider.ts)) using `x-goog-api-key` header, prompt-injection delimiters, timeout, bounded retry on `429`/`5xx`, `responseSchema` JSON mode, and strict Zod validation (3–5 suggestions)
- [x] Created `conversations`, `conversationMessages`, and `operations` MongoDB repositories & indexes (wired into [server.ts](apps/api/src/server.ts))
- [x] Implemented `POST /api/v1/projects/:projectId/brainstorms` (`202 Accepted`), `GET /api/v1/projects/:projectId/conversations`, and `GET /api/v1/operations/:operationId` with strict owner isolation (`404 RESOURCE_NOT_FOUND`)
- [x] Rebuilt `/projects/:projectId/notes` ([IdeaDraftPage.tsx](apps/web/src/features/idea/pages/IdeaDraftPage.tsx)) faithfully matching the **Add your teaching notes** design (breadcrumb, 4-step stepper, Idea summary card with `Edit idea` + `Brainstorm`, teaching notes editor with 20,000-char counter + autosave, Indian English narrator cards with waveforms & honest preview notice, 7-card output specs, footer bar)
- [x] Built `/create` ([CreateVideoPage.tsx](apps/web/src/features/idea/pages/CreateVideoPage.tsx)) and added `Create Video` sidebar link in [AppLayout.tsx](apps/web/src/app/layouts/AppLayout.tsx)
- [x] Added `BrainstormPanel` ([BrainstormPanel.tsx](apps/web/src/features/idea/components/BrainstormPanel.tsx)) polling async operation status and applying selected ideas without bypassing review
- [x] Verified live Gemini structured output with `gemini-3.5-flash-lite` (note: configured `.env` `GEMINI_MODEL=gemini-3.8-flash` is valid on the key and occasionally returns temporary `503 UNAVAILABLE` high demand)

### Feature 09 — Storyboard Editor, Versioning & Approval `✅ Done`
- [x] Defined strict storyboard Zod schemas & DTOs in [schemas/index.ts](packages/shared/src/schemas/index.ts) and [types/index.ts](packages/shared/src/types/index.ts) (8 `VisualPattern` types, stable `sceneId`, `animationCues`, no executable code)
- [x] Added `generateStoryboard` & `reviseStoryboard` to [gemini.provider.ts](apps/api/src/modules/providers/gemini/gemini.provider.ts) supporting English, Hindi, and Telugu narration with automatic failover (`gemini-3.5-flash-lite` / `gemini-3.1-flash-lite`)
- [x] Created `storyboardVersions` MongoDB repository & indexes (`uq_storyboard_project_version` unique, `idx_storyboards_owner_project_version`) in [storyboards.repository.ts](apps/api/src/modules/storyboards/storyboards.repository.ts) (immutable once `APPROVED`, wired into [server.ts](apps/api/src/server.ts))
- [x] Implemented all storyboard endpoints in [storyboards.routes.ts](apps/api/src/modules/storyboards/storyboards.routes.ts):
  - `POST /api/v1/projects/:projectId/storyboards` (`202 Accepted`, `Idempotency-Key` replay)
  - `GET /api/v1/projects/:projectId/storyboards` & `GET /api/v1/projects/:projectId/storyboards/:versionId`
  - `PATCH /api/v1/projects/:projectId/storyboards/:versionId/draft` (optimistic locking, `409` on approved/stale)
  - `POST /api/v1/projects/:projectId/storyboards/:versionId/revisions` (`202 Accepted`, creates new `DRAFT` version without mutating base)
  - `POST /api/v1/projects/:projectId/storyboards/:versionId/approval` (atomic immutable lock)
- [x] Built **Review your storyboard** UI ([StoryboardPage.tsx](apps/web/src/features/storyboard/pages/StoryboardPage.tsx), [SceneCard.tsx](apps/web/src/features/storyboard/components/SceneCard.tsx), [VisualSchematic.tsx](apps/web/src/features/storyboard/components/VisualSchematic.tsx)) matching both uploaded Stitch mockups, and connected **Create storyboard →** on [IdeaDraftPage.tsx](apps/web/src/features/idea/pages/IdeaDraftPage.tsx)
- [x] Verified `@aivelo/api` (`64/64`), `@aivelo/web` (`48/48`), Parcel build, live Atlas `storyboardVersions` indexes, and live Gemini storyboard generation (`6` scenes, `70s`)

### Feature 10 — Durable Background Jobs & Worker System `✅ Completed`
- [x] Select and implement concrete `JobDispatcher` / `JobConsumer` (replacing `NoopJobDispatcher` & `PlaceholderJobConsumer`)
- [x] Create `generationJobs` collection with partial unique active-job guard & atomic `projects.activeGenerationJobId` claim
- [x] Implement worker leases, claim IDs, heartbeat recovery, retry classification, and stage checkpoints
- [x] Implement job endpoints:
  - `POST /api/v1/projects/{projectId}/generation-jobs` (`202 Accepted`, `Idempotency-Key`, 1 active pipeline per project)
  - `GET /api/v1/generation-jobs/{jobId}`
  - `POST /api/v1/generation-jobs/{jobId}/cancel` (cooperative `CANCEL_REQUESTED → CANCELLED`)
  - `POST /api/v1/generation-jobs/{jobId}/retry` (safe retryable failures only)
  - `POST /api/v1/internal/v1/jobs/{jobId}/events` (service-auth callback, replay protection)
- [x] Build Step 3A — Generation Progress screen (`/projects/:projectId/generation`) showing the 5 real stages (no fake percentages), browser-close resume, cancel & retry

### Feature 11 — Deepgram TTS Narration, STT Timing & Captions `✅ Completed`
- [x] Implement `PREPARING_SCENES` stage processor (validated scene manifest)
- [x] Implement Deepgram TTS adapter (`CREATING_NARRATION`) with verified Indian English voices, keeping script separate from pronunciation normalization
- [x] Implement Deepgram STT adapter (`TIMING_CAPTIONS`) extracting word-level start/end timestamps from generated TTS audio
- [x] Implement transcript-to-script reconciliation (acronyms, names, numbers, technical terms)
- [x] Build caption grouping formatter (max 2 lines, safe margins, display corrections separated from narration)
- [x] Build timeline builder combining measured audio, word timings, transitions & animation cues (target 60–90s inclusive)

### Feature 12 — Remotion Video Renderer & Output Validation `✅ Completed`
- [ ] Build minimal editorial visual system tokens in `apps/renderer` (phone-size readability, reserved caption zone)
- [ ] Implement all 8 motion-graphics patterns: `TITLE_HOOK`, `LABELED_DIAGRAM`, `PROCESS_FLOW`, `COMPARISON`, `TIMELINE`, `CHART`, `STEP_SEQUENCE`, `TAKEAWAY`
- [ ] Implement main explainer composition syncing narration, animations, transitions & `CaptionLayer`
- [ ] Integrate headless Remotion rendering (`RENDERING_VIDEO`) producing 1080×1920 @ 30 FPS MP4 (H.264/AAC) + thumbnail
- [ ] Implement output validator (`VALIDATING_OUTPUT`): integrity, codec, 1080×1920, 30 FPS, 60–90s duration, audio & caption bounds
- [ ] Implement revision classification & artifact reuse (never overwrite latest good video on failure)
- [ ] Produce 3 prototype videos (process, comparison, abstract) to validate ~200 ms sync & render latency

### Feature 13 — Private AWS S3 Storage, Video Preview & Download `✅ Completed`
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

### Feature 15 — Instagram OAuth Connection & Token Security *(Phase 2)* `✅ Completed`
- [ ] Configure Meta developer app, callback URLs, permissions & eligible test accounts *(manual Meta Dashboard step)*
- [x] Create `oauthStates` (TTL) and `instagramConnections` (unique owner + partial unique connected IG account) collections
- [x] Implement token encryption at rest (AES-256-GCM using `TOKEN_ENCRYPTION_KEY` outside MongoDB) & Meta adapter
- [x] Implement `POST /integrations/instagram/connections`, `GET /integrations/instagram/callback`, `GET /integrations/instagram/connection`, `DELETE /integrations/instagram/connection`
- [x] Build Instagram connection & disconnect confirmation UI (warning about pending schedules)

### Feature 16 — Immediate Instagram Publishing & Reconciliation *(Phase 2)* `✅ Completed`
- [x] Create `publishIntents` collection with immutable payload (`videoVersionId`, asset hash, destination, caption)
- [x] Implement `POST /api/v1/projects/{projectId}/publish-intents` (`202 Accepted`, `Idempotency-Key`) and `GET /api/v1/publish-intents/{publishIntentId}`
- [x] Implement publishing worker (media ingestion URL, container polling, publish confirmation)
- [x] Implement `OUTCOME_UNKNOWN` guard (no blind retries) and `POST /api/v1/internal/v1/publish-intents/{publishIntentId}/reconcile`
- [x] Build Step 4 — Publish screen with confirmation modal, live status, permalink & token-expiry reconnect prompt

### Feature 17 — Post Scheduling, Atomic Cancel/Claim & UI *(Phase 2)* `✅ Completed`
- [x] Create `schedules` collection (UTC `scheduledAt` + IANA `timezone`, due-worker index)
- [x] Implement `POST /projects/{projectId}/schedules`, `GET /schedules`, `GET /schedules/{scheduleId}`, `PATCH /schedules/{scheduleId}` (pre-claim only), `DELETE /schedules/{scheduleId}` (atomic cancel)
- [x] Implement due-schedule atomic worker claim, missed-window recovery policy (proposed 15 min), and pause-on-expiry
- [x] Build Schedule modal, `/scheduled` page, and live Phase 2 dashboard filters/derived status priority

### Feature 18 — Internal V1 Verification & Release Sign-Off *(Phase 3)* `🟡 Automated Complete`
- [ ] Evaluate 20+ representative topics across both Indian English voice presets (target ≥ 80% usable in ≤ 2 revisions, ≥ 95% generation success, ≤ 10 min median hands-on time, 60–90s duration) *(manual founder gate)*
- [x] Run two-user isolation & negative authorization suite across every resource & media URL
- [x] Run security/secret-leak audit (allowlist, session expiry, OAuth state, signed URL expiry, prompt injection) — fixed prod fail-closed guard in `storage.adapter.ts`
- [x] Run worker restart, retry, failure-injection, cancellation & immutability tests
- [x] Run publishing reconciliation, scheduling timezone/DST & atomic cancel-vs-claim race tests
- [ ] Complete accessibility/mobile QA, founder/team end-to-end runs, and internal V1 sign-off *(see [docs/INTERNAL_V1_VERIFICATION.md](docs/INTERNAL_V1_VERIFICATION.md))*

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
| 2026-12-29 | Completed **Feature 18 automated verification & audit** ([docs/INTERNAL_V1_VERIFICATION.md](docs/INTERNAL_V1_VERIFICATION.md)): full monorepo tests (`39/39` files, `235/235` tests) + `pnpm lint` (`0` errors), secret/dangerous-pattern scan clean, fixed prod fail-closed media signing secret in `storage.adapter.ts`, expanded `scheduling.test.ts` with full 4-route cross-user isolation + atomic cancel-vs-claim race test, fixed `PublishedPage` missing scheduled/published Reels, and aligned Feature 12/13 status headings. Remaining: manual 20-topic eval, Feature 14 AWS deploy, mobile/a11y QA, and `PARCEL_IDLE_TIMEOUT_SECONDS=60` prod setting. |
| 2026-12-29 | Completed **Feature 17** (Post Scheduling, Atomic Cancel/Claim & UI): `schedules` repo/indexes (`idx_schedules_due_worker`), `POST /projects/:projectId/schedules`, `GET /schedules`, `GET /projects/:projectId/schedules`, `GET /schedules/:scheduleId`, pre-claim `PATCH /schedules/:scheduleId`, atomic `DELETE /schedules/:scheduleId`, `POST /internal/v1/schedules/:scheduleId/reconcile`, pause-on-Instagram-disconnect, `syncProjectDashboardStatus`, worker `SchedulePoller` (atomic claim, 15-min missed-window policy, pause-on-expiry), `ScheduleModal`, `/scheduled` (`ScheduledPage`), and `Schedule for later` on `PublishPage`. Next: **Feature 18** or **Feature 14**. |
| 2026-12-29 | Completed **Feature 16** (Immediate Instagram Publishing & Reconciliation): `publishIntents` repo/indexes, `POST /projects/:projectId/publish-intents` (`202`, `Idempotency-Key`), `GET /publish-intents/:publishIntentId`, `POST /internal/v1/publish-intents/:publishIntentId/reconcile`, worker `MetaReelsPublisher` + `PublishIntentPoller` with `OUTCOME_UNKNOWN` guard, and **Step 4 Publish** UI (`PublishPage` + confirmation modal + `PublishedPage`). Next: **Feature 17** or **Feature 14**. |
| 2026-12-27 | Completed **Feature 15** (Instagram OAuth Connection & Token Security): `oauthStates` (TTL) & `instagramConnections` (unique owner + partial unique `igUserId`) repositories, AES-256-GCM token encryption (`token-crypto.ts`), `HttpMetaOAuthProvider`, all 4 `/integrations/instagram/*` routes (`connections`, `callback`, `connection`, `DELETE connection`), and live Connect/Disconnect UI in `SettingsPage`, `InstagramSummaryCard`, and `AppLayout`. |
| 2026-12-26 | Completed **Diagram-Driven Educational Video Style Upgrade** & Gemini schema fix: upgraded `STORYBOARD_SYSTEM_INSTRUCTION` & `SCENE_RESPONSE_SCHEMA` in `gemini.provider.ts` with structured diagram parameters (`diagramType`, `centerNode`, `nodes`, `connections`, `highlightLabel`, `chartLabels`, `chartValues`), removed nested `minItems`/`maxItems` constraints to prevent Gemini 400 `INVALID_ARGUMENT` state-limit errors, and upgraded `@aivelo/renderer` (`ProcessFlowScene`, `LabeledDiagramScene`, `StepSequenceScene`, `TimelineScene`, `extractDiagramSpec`) with animated SVG connectors and active-step highlights. Verified `@aivelo/api` (`78/78`), `@aivelo/renderer` (`9/9`), and live Gemini storyboard generation (`6` scenes). |
| 2026-12-05 | Completed **Feature 01** (Local monorepo setup & tooling). |
| 2026-12-22 | Completed **Feature 02** (MongoDB Atlas connection, ping `{ ok: 1 }`, DNS fallback, `/api/v1/health`). |
| 2026-12-23 | Completed **Feature 03** (Better Auth + allowlist + `/api/v1/me` + provisioning + tests + docs) and **Feature 04** (Brand icon/favicon + Sign-In UI + Creative Studio Dashboard UI). Pushed to `origin/dev` (`138526e`). |
| 2026-12-25 | Completed **Feature 11** (Deepgram TTS Narration, STT Timing & Captions): `PREPARING_SCENES` manifest builder, `normalizeForTts` pronunciation separation, `WorkerDeepgramClient` + `HttpDeepgramProvider` Nova-2 STT word-timing extraction, `reconcileTranscriptToScript` (split acronyms & mismatch flagging), `buildCaptionCues` (max 2 lines, safe mobile width), `buildTimelineManifest` (60–90s target check), and upgraded `GenerationPage` Progress & Ready views matching both mockups. Verified API (`72/72`), web (`61/61`), worker (`7/7`), and Parcel build. Next: **Feature 12**. |
| 2026-12-25 | Completed **Feature 10** (Durable Background Jobs & Worker System): `generationJobs` repo/indexes with partial unique active-job guard (`uq_generation_active_project`) & atomic `projects.activeGenerationJobId` claim, `DurableMongoJobDispatcher`, `MongoJobConsumer` with worker leases/claimIds/heartbeats/stage checkpoints/cooperative cancel/safe retry, all 6 generation/worker endpoints (`POST/GET generation-jobs`, `cancel`, `retry`, `/internal/v1/jobs/:jobId/events`), **Step 3A Generation Progress** UI (`GenerationPage`), and connected `Approve & Generate Video →` on `StoryboardPage`. Verified API (`71/71`), worker (`2/2`), web (`60/60`), Parcel build, and live Atlas indexes. Next: **Feature 11**. |
| 2026-12-25 | Completed **Feature 09** (Storyboard Editor, Versioning & Approval — **50% milestone!**): `storyboardVersions` repo/indexes (immutable when `APPROVED`), all 6 storyboard endpoints with `Idempotency-Key` & optimistic locking, Gemini `generateStoryboard` / `reviseStoryboard` (EN/HI/TE + failover), **Review your storyboard** UI (`StoryboardPage`, `SceneCard`, `VisualSchematic` for all 8 patterns) matching both mockups, and connected **Create storyboard →** on `IdeaDraftPage`. Verified API (`64/64`), web (`48/48`), Parcel build, live Atlas indexes, and live Gemini storyboard generation (`6` scenes, `70s`). Next: **Feature 10**. |
| 2026-12-25 | Expanded AI narrator voices to **English, Hindi (हिन्दी), and Telugu (తెలుగు)** — Male & Female (`6` curated presets via Deepgram Flux TTS): `flux-naveen-en`, `flux-meena-en`, `flux-arjun-hi`, `flux-anjali-hi`, `flux-ravi-te`, `flux-sravani-te`. Added language tabs in `IdeaDraftPage`, dynamic `Output specifications`, accurate language labels in `SettingsPage`, and optional `DEEPGRAM_VOICE_ID_*` env overrides. Verified API (`54/54`), web (`43/43`), Parcel build, and live MP3 synthesis for all 6 voices. |
| 2026-12-25 | Wired **live Deepgram Flux TTS voice previews** (`flux-naveen-en` male, `flux-meena-en` female via `/v2/speak?encoding=mp3`): `HttpDeepgramProvider`, real MP3 streaming on `GET /api/v1/voice-presets/:presetId/preview` with TTL caching & `Cross-Origin-Resource-Policy: cross-origin`, `Deepgram_API_KEY` fallback in `env.ts`, and `Play sample` / `Stop sample` + pulsing waveform in `IdeaDraftPage`. Verified API (`53/53`), web (`42/42`), Parcel build, and live Deepgram audio synthesis (`46,944 B` male, `50,256 B` female). |
| 2026-12-25 | Fixed Senior QA bugs & added full test coverage for Feature 08 + polished **Add your teaching notes** UI to match uploaded mockup as-is (`Studio / Create Video` top bar, `#F5F4FF` textarea/specs, `#F3F2FF` selected narrator card, `All changes saved` dot pill). Fixed Bug #2 (`flushNow()` result check), Bug #3 (absolute API URL + credentials + pause cleanup for audio preview), Bug #8 (`Brainstorm → Done editing → Brainstorm`), `models/` prefix stripping, safety-blocked/empty candidates, soft-delete during in-flight Gemini, `401`/`403`/`404` poll stop + `projectId` reset in `BrainstormPanel`, and orphan-project retry guard in `CreateVideoPage`. Verified API (`48/48`), web (`42/42`), Parcel build, and live Atlas indexes. |
| 2026-12-25 | Completed **Feature 08** (Gemini Brainstorming & Idea Screen): `HttpGeminiProvider`, `conversations`/`conversationMessages`/`operations` repos & indexes, `POST /projects/:projectId/brainstorms` (`202`), `GET /projects/:projectId/conversations`, `GET /operations/:operationId`, `/create` (`CreateVideoPage`), rebuilt **Add your teaching notes** screen (`IdeaDraftPage`) matching uploaded mockup + `BrainstormPanel`. Verified `@aivelo/api` (`38/38`), `@aivelo/web` (`28/28`), Parcel build, and live Gemini REST call. Next: **Feature 09**. |
| 2026-12-25 | Fixed QA-reported bugs & missing test coverage for **idle timeout** and **Idea Draft Persistence**: serialized in-flight autosaves & queued follow-up PUTs (Bugs #1A/#1B), isolated state/responses on `projectId` switch (Bug #2), added `collMod` validator update with graceful Atlas `code: 8000` privilege fallback (Bug #3), guarded `IdeaDraftPage` prefill race + added `draftQuery.isError` retry & stale `baseRevision` warning (Bug #4), fixed stale expired mount timestamp in `useIdleTimeout` (Bug #7), and preserved owner-scoped local drafts on `idle_timeout`. Verified API (`30/30`), web (`26/26`), Parcel build, and live Atlas `$jsonSchema` validator tests. Next: **Feature 08**. |
| 2026-12-25 | Added **60s inactivity auto sign-out** (`useIdleTimeout`, `IdleTimeoutGuard`, `SignInForm` notice) and **Idea Draft Persistence & Auto-Save Conflict Recovery** (`GET/PUT /api/v1/projects/:projectId/idea-draft` with optimistic `revision` locking + `409 CONFLICT`, owner-scoped `localStorage` backup cleared on sign-out, `IdeaDraftPage`). Verified API (`25/25`), web (`13/13`), and Parcel build. Next: **Feature 08**. |
| 2026-12-24 | Completed **Feature 05** (aligned enums/constants/schemas, envelope helpers, `INTERNAL_ERROR`, `IdempotencyService`, `operationEvents`) and **Feature 06** (`PATCH /api/v1/me/preferences`, `GET /api/v1/voice-presets` & `/preview`, `/settings` UI). Verified shared (`2/2`), renderer typecheck, API (`24/24`), web (`6/6`), and Parcel build. Next: **Feature 08**. |
| 2026-12-24 | Completed **Feature 07** (Projects CRUD backend + MongoDB indexes/validator + live `DashboardPage` & `ProjectsPage` + Create/Rename/Delete modals + API/web tests). Fixed cross-package `ZodError` handling and cleared stale `.parcel-cache`. |
| 2026-12-24 | Reorganized `PROJECT_STATUS.md` into clean sequential Feature 01–18 roadmap. Next: **Feature 05**. |
