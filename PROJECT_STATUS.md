# Aivelo — Project Status & Step-by-Step Build Plan

> **Last updated:** 2026-12-23  
> **Release target:** Internal V1 (Founder & approved team members only)  
> **Workflow:** `Idea → Review storyboard → Generate & review video → Publish / Schedule`  
> **Active docs baseline:**
> - [Aivelo_PRD_Updated_November_27_2026.md](documents/Aivelo_PRD_Updated_November_27_2026.md) (PRD v2.1)
> - [Aivelo_System_Design_Document_v1.0.md](documents/Aivelo_System_Design_Document_v1.0.md)
> - [Aivelo_API_Design_Specification_v1.0.md](documents/Aivelo_API_Design_Specification_v1.0.md)
> - [Aivelo_OpenAPI_v1.0.yaml](documents/Aivelo_OpenAPI_v1.0.yaml)
> - `documents/Aivelo_MongoDB_Database_Design_v1.0.docx`
> - [Aivelo_Workflow_and_State_Design_v1.0.md](documents/Aivelo_Workflow_and_State_Design_v1.0.md)
> - [Aivelo_Phase_1_Idea_to_Export_Implementation_Design_v1.0.md](documents/Aivelo_Phase_1_Idea_to_Export_Implementation_Design_v1.0.md)
> - [Aivelo_Phase_2_3_Instagram_Delivery_and_V1_Verification_v1.0.md](documents/Aivelo_Phase_2_3_Instagram_Delivery_and_V1_Verification_v1.0.md)

---

## Status Legend

- `[x]` **Done** — Implemented and verified with real execution/tests.
- `[~]` **Scaffolded** — Initial placeholder/boundary code exists; feature logic is not yet built.
- `[ ]` **Not Started** — Planned task not yet implemented.
- `[!]` **Blocked / Decision Pending** — Waiting on an open decision, provider access, or verification.

---

## 1. Current Progress Snapshot

| Phase | Scope | Completed | Scaffolded | Remaining |
|---|---|---|---|---|
| **Phase 0** | Setup, DB connection, provider verification & pipeline proof | **2** (`P0-01`, `P0-02`) | 0 | 6 |
| **Phase 1** | Idea to Export (Auth, DB, API, Worker, AI/Media, Remotion, Web UI, CI/AWS) | 0 (except `/health`) | ~15 module boundaries | 77 tasks (grouped 1A–1K) |
| **Phase 2** | Instagram Delivery (OAuth, Publish Now, Scheduling, Reconciliation, UI) | 0 | 2 placeholder routes | 25 tasks (grouped 2A–2D) |
| **Phase 3** | Internal V1 Verification (Quality, Isolation, Reliability, Sign-off) | 0 | 0 | 13 tasks (grouped 3A–3C) |

### What Is Actually Done Right Now
1. **Local Monorepo Setup (`P0-01`)** — `pnpm` workspace (`apps/web`, `apps/api`, `apps/worker`, `apps/renderer`, `packages/shared`, `packages/config`, `packages/logger`), ESLint/Prettier/TSConfig, `.github/workflows/ci.yml`, and structural scaffolds for all apps/modules.
2. **Node.js → MongoDB Atlas Connection (`P0-02`)** — Verified real connection from `@aivelo/api` to `cluster0.d4pl51g.mongodb.net` (`aivelo` database), `db.command({ ping: 1 })` returned `{ ok: 1 }`, guarded Windows loopback DNS fallback added in [database.ts](apps/api/src/config/database.ts), startup gated on successful DB connect in [server.ts](apps/api/src/server.ts), `GET /api/v1/health` verified returning `status: "ok"` and `checks.database: "connected"`, and `@aivelo/api` build/typecheck/unit tests (`2/2`) passing.

### What Is Only Scaffolded (Not Built Yet)
- `apps/api/src/modules/*`: placeholder folders/types only (`auth`, `users`, `preferences`, `projects`, `conversations`, `brainstorming`, `storyboards`, `operations`, `generation`, `timeline`, `rendering`, `assets`, `video-versions`, `providers/gemini`, `providers/deepgram`).
- `apps/api/src/queues/job-dispatcher.ts`: `NoopJobDispatcher` only.
- `apps/worker`: `PlaceholderJobConsumer` and processor interface registry only.
- `apps/renderer`: `SmokeTestComposition`, basic `SceneContainer`, `CaptionLayer`, `FadeTransition`, and 8 pattern label stubs only (no real animations yet).
- `apps/web`: `DashboardPage` skeleton + `FeaturePlaceholder` screens for routes (no Auth screen or real API workflows yet).
- `packages/shared`: initial enums/constants/health & error schemas only (needs alignment with OpenAPI/DB/Workflow specs).

---

## 2. Spec Discrepancies & Issues to Resolve Early

Before building features, reconcile these mismatches discovered across the docs and current code:

| # | Area | Current Code / Doc A | Target Spec / Doc B | Resolution Task |
|---|---|---|---|---|
| 1 | `GenerationStage` enum | `packages/shared`: 6 lowercase values (`narration`, `transcription`, `timeline`, `captions`, `rendering`, `validation`) | API / Workflow / DB docs: 5 uppercase values (`PREPARING_SCENES`, `CREATING_NARRATION`, `TIMING_CAPTIONS`, `RENDERING_VIDEO`, `VALIDATING_OUTPUT`) | `P1-01` |
| 2 | `OperationStatus` & `VisualPattern` enums | `packages/shared`: lowercase / kebab-case | API / DB / OpenAPI: uppercase / `SCREAMING_SNAKE_CASE` (`TITLE_HOOK`, `LABELED_DIAGRAM`, etc.) | `P1-01` |
| 3 | `ProjectStatus` enum | `packages/shared`: single global lifecycle enum (`draft`, `ideating`, `generating`, etc.) | Workflow & State Design: Project is a container with pointers (`currentStoryboardVersionId`, `latestSuccessfulVideoVersionId`, `activeGenerationJobId`); dashboard status is derived | `P1-01` |
| 4 | Error code naming | `apps/api/src/middleware/error-handler.ts`: `INTERNAL_SERVER_ERROR` | API Design Spec: `INTERNAL_ERROR` | `P1-02` |
| 5 | Success / list envelope | `/health` returns raw `HealthResponse` | API Design Spec: `{ data, meta: { requestId, pagination? } }` | `P1-02` |
| 6 | Route name wording | Phase 1 doc mentions `/storyboard-versions/:id/approve`, `/video-versions/:id/approve`, `/assets/:id/download` | Authoritative `Aivelo_OpenAPI_v1.0.yaml` uses `/storyboards/{versionId}/approval`, `/videos/{videoVersionId}/approval`, `/videos/{videoVersionId}/download`, `/assets/{assetId}/access` | `P1-01` (follow OpenAPI YAML) |
| 7 | Conversations endpoint | Listed in API Design doc table (`GET /projects/{projectId}/conversations`) | Not present in `Aivelo_OpenAPI_v1.0.yaml` | `P1-01` (confirm & add to OpenAPI if UI needs it) |
| 8 | Env key casing mismatch | `.env` currently has `Deepgram_API_KEY` | `apps/api/src/config/env.ts` expects `DEEPGRAM_API_KEY` | `P0-03` |
| 9 | Env provider mismatch | `.env` contains `ELEVENLABS_*` keys | PRD/System Design specify Deepgram TTS + STT only (no ElevenLabs) | `P0-03` (clarify/clean up) |
| 10 | Missing env variables | `.env` does not yet contain `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `APPROVED_USER_EMAILS`, `AWS_*`, `META_*`, `TOKEN_ENCRYPTION_KEY` | Needed as respective phases begin | `P0-03`, `P1-08`, `P1-56`, `P2-01` |

---

## 3. Open Architectural Decisions (Confirm When Reached — Do Not Guess)

- [ ] **Better Auth schema & IDs:** Exact collection names (`user`, `session`, `account`, `verification`), `_id` type (`ObjectId` vs string), cookie name, and CSRF configuration for installed `better-auth` version.
- [ ] **User preferences storage:** Embed `preferences` on Better Auth `user` document OR use a separate `userProfiles` collection (choose one).
- [ ] **Gemini model ID:** Verify account access and pin initial model ID server-side (PRD notes `gemini-3.8-flash` — verify availability in current account).
- [ ] **Deepgram voice & model IDs:** Audition and lock 1 Indian English Male and 1 Indian English Female TTS voice/model ID + STT model ID after listening tests.
- [ ] **Durable queue & scheduler technology:** Select implementation behind `JobDispatcher` / `JobConsumer` (e.g., Mongo-backed polling vs Redis/BullMQ vs SQS/EventBridge).
- [ ] **AWS topology:** Compute for API/worker/Remotion, private S3 bucket naming/region, IAM permissions, signed URL TTL, and networking.
- [ ] **Operational policies:** Job lease duration/heartbeat, per-stage retry counts/backoff, idempotency expiry (proposed 7 days), OAuth state TTL, late-schedule recovery window (proposed 15 min), and temporary artifact cleanup.
- [ ] **Meta Instagram API details:** Exact Meta app product, API version, permissions, account eligibility rules, token lifecycle, and `OUTCOME_UNKNOWN` reconciliation lookup endpoint.
- [ ] **Health endpoint split:** Decide public liveness payload vs internal detailed diagnostics.

---

## 4. Complete Step-by-Step Task Plan

### Phase 0 — Setup, Environment & Core Pipeline Proof

- [x] `P0-01` **Local monorepo setup & tooling** — `pnpm` workspace, TypeScript/ESLint/Prettier configs, CI workflow skeleton, initial scaffolds for `web`, `api`, `worker`, `renderer`, `shared`, `logger`, `config`. *(Completed by user + initial repo setup)*
- [x] `P0-02` **Node.js → MongoDB Atlas connection** — Verify `MONGODB_URI` loads from root `.env`, connect to `aivelo` DB, verify `db.command({ ping: 1 })` returns `{ ok: 1 }`, add guarded Windows loopback DNS fallback in [database.ts](apps/api/src/config/database.ts), gate Express `app.listen()` on DB connect, verify `GET /api/v1/health` returns `database: "connected"`, and confirm build/typecheck/unit tests pass.
- [ ] `P0-03` **Clean up environment configuration** — Rename `Deepgram_API_KEY` → `DEEPGRAM_API_KEY` in `.env`, confirm whether `ELEVENLABS_*` keys are unused/removed, update `.env.example` files and `apps/api/src/config/env.ts` / `apps/worker/src/config/env.ts` schemas (keep secrets out of Git).
- [ ] `P0-04` **Verify Gemini API access & model ID** — Smoke-test the configured Gemini API key and model ID with a minimal structured JSON output request.
- [ ] `P0-05` **Audition Deepgram TTS voices & verify STT word timestamps** — Test available Indian English Male and Female voices, confirm pronunciation on Indian names/acronyms/numbers, verify STT word-level timestamps on generated audio, and record chosen model/voice IDs.
- [ ] `P0-06` **Verify licensing & provider terms** — Confirm current Remotion, Deepgram, and Gemini terms/eligibility for internal team use and publishing.
- [ ] `P0-07` **Prove the core video pipeline (3 prototype videos)** — Generate 3 representative 60–90s videos (process, comparison, abstract concept) via Gemini → Deepgram TTS → Deepgram STT → Remotion; test both voices, caption sync (~200 ms target), and 1 scene revision each. Measure render latency & resource usage.
- [ ] `P0-08` **Begin Meta developer app investigation (early parallel prep)** — Check Meta app requirements, callback URLs, permissions, and eligible Instagram professional test accounts early so Phase 2 is not blocked by external review.

**Phase 0 Exit Gate:** Verified model/voice IDs and 3 useful, synchronized 60–90s videos produced reliably with measured render latency.

---

### Phase 1 — Idea to Export (Internal V1 Core)

#### 1A. Shared Contracts & API Foundation
- [ ] `P1-01` **Align shared enums, types & schemas (`@aivelo/shared`)** — Standardize `StoryboardStatus`, `OperationType`, `OperationStatus`, `GenerationJobStatus` (including `CANCEL_REQUESTED`), `GenerationStage` (5 spec stages), `VideoStatus`, `VisualPattern` (`TITLE_HOOK`, `LABELED_DIAGRAM`, `PROCESS_FLOW`, `COMPARISON`, `TIMELINE`, `CHART`, `STEP_SEQUENCE`, `TAKEAWAY`), `AssetType`, `AssetStatus`, `InstagramConnectionStatus`, `PublishIntentStatus`, `ScheduleStatus`, and align `Aivelo_OpenAPI_v1.0.yaml` (decide on `GET /projects/{projectId}/conversations`).
- [ ] `P1-02` **Standardize API response/error envelopes & helpers** — Implement `{ data, meta: { requestId, pagination? } }` success/list envelope helpers, standardize `INTERNAL_ERROR` / `RESOURCE_NOT_FOUND` / `CONFLICT` / `IDEMPOTENCY_KEY_REUSED` / `UNAUTHENTICATED` / `FORBIDDEN` / `RATE_LIMITED` / `PROVIDER_UNAVAILABLE` error codes in [error-handler.ts](apps/api/src/middleware/error-handler.ts).
- [ ] `P1-03` **Extend request validation & pagination middleware** — Support Zod validation for `body`, `params`, `query`, and cursor pagination helpers (`limit` default 20, max 100, opaque `nextCursor`, `hasMore`).
- [ ] `P1-04` **Implement idempotency middleware/service** — Persist `Idempotency-Key` records scoped by `(ownerId, scope, key)` with canonical payload SHA-256 hash; replay returns original result, mismatched payload returns `409 IDEMPOTENCY_KEY_REUSED`.
- [ ] `P1-05` **Configure CORS, CSRF, rate-limiting & security headers** — Align Helmet, `WEB_ORIGIN` CORS (`credentials: true`), cookie-compatible CSRF protection, body-size limits, and bounded rate limits on expensive AI/generation endpoints.
- [ ] `P1-06` **Add structured operation event logger** — Create append-only `operationEvents` writer recording correlation ID, actor (`USER`/`SYSTEM`/`WORKER`), stage, duration, retry count, and safe metadata (no secrets/raw notes).
- [ ] `P1-07` **Verify `/api/v1/health` liveness vs readiness** — Confirm whether public `/health` hides internal diagnostics and keep readiness accurate for DB status.

#### 1B. Authentication & Private Access (`Better Auth`)
- [x] `P1-08` **Configure Better Auth with MongoDB adapter** — Configured `better-auth@1.7.29` with `mongodbAdapter(db, { client })` reusing existing `aivelo` connection, `BETTER_AUTH_SECRET` & `BETTER_AUTH_URL` startup validation, `user.additionalFields` (`defaultVoicePresetId`, `timezone`), `toNodeHandler(auth)` mounted at `/api/auth/*` before `express.json()`, and documented endpoints/collections in [docs/AUTHENTICATION.md](docs/AUTHENTICATION.md).
- [x] `P1-09` **Implement approved-email allowlist gate** — Fail-closed `AIVELO_ALLOWED_EMAILS` check enforced in `databaseHooks.user.create.before`, `databaseHooks.user.update.before`, `databaseHooks.session.create.before`, and `requireAuth`; `emailAndPassword.disableSignUp: true`; controlled internal provisioning script in [provision-user.ts](apps/api/src/scripts/provision-user.ts).
- [x] `P1-10` **Wire `requireAuth` middleware** — Replaced stub in [apps/api/src/modules/auth/index.ts](apps/api/src/modules/auth/index.ts) with [require-auth.ts](apps/api/src/middleware/require-auth.ts) verifying Better Auth session cookies via `fromNodeHeaders`, checking expiration & allowlist, attaching typed `req.authUser` and `req.authSession`.
- [~] `P1-11` **Enforce owner-scoping helpers** — `getAuthenticatedUser(req)` derives `ownerId` strictly from session (never client body/query/headers); apply across upcoming resource repositories as each module is built.
- [x] `P1-12` **Auth integration tests** — 11 tests in [auth.test.ts](apps/api/tests/auth.test.ts) + 3 tests in [App.test.tsx](apps/web/src/App.test.tsx) passing (sign-in, invalid/unknown creds, disabled signup, allowlist blocking & revocation, expired/post-sign-out rejection, spoofing protection, CORS/origin rejection, production `Secure` cookie flag, rate limiting, frontend redirects). *(Live Atlas end-to-end test pending user adding `BETTER_AUTH_SECRET` & `AIVELO_ALLOWED_EMAILS` to `.env` and provisioning first user.)*

#### 1C. MongoDB Schemas, Validators, Indexes & Repositories
- [ ] `P1-13` **Choose ID & preferences persistence pattern** — Finalize `ObjectId` vs string reference matching Better Auth `_id`, and finalize embedded `user.preferences` vs `userProfiles` collection.
- [ ] `P1-14` **Create database bootstrap/index script (idempotent)** — Create `$jsonSchema` validators and indexes for Phase 1 collections (`projects`, `conversations`, `conversationMessages`, `operations`, `storyboardVersions`, `generationJobs`, `assets`, `videoVersions`, `idempotencyRecords`, `operationEvents`).
- [ ] `P1-15` **Implement `projects` model/repository** — Owner-scoped CRUD, soft-delete (`deletedAt`), current pointers (`activeConversationId`, `currentStoryboardVersionId`, `approvedStoryboardVersionId`, `latestVideoVersionId`, `latestSuccessfulVideoVersionId`, `activeGenerationJobId`), and atomic generation-slot claim/release.
- [ ] `P1-16` **Implement `conversations`, `conversationMessages` & `operations` repositories** — Bounded append-only messages, cursor ordering, and durable operation status/result tracking.
- [ ] `P1-17` **Implement `storyboardVersions` repository** — Immutable snapshots, unique `(projectId, version)`, `contentHash` (SHA-256), optimistic version checks, reject in-place mutations on `APPROVED` versions.
- [ ] `P1-18` **Implement `generationJobs`, `assets` & `videoVersions` repositories** — Partial unique active-job guard, unique `(ownerId, idempotencyKey)`, unique `(storage.bucket, storage.objectKey)`, unique `(projectId, version)`, and never overwrite `latestSuccessfulVideoVersionId` on failed renders.
- [ ] `P1-19` **Verify MongoDB Atlas transaction support & index explain plans** — Verify multi-document transactions on Atlas cluster (e.g., job creation + project claim) and inspect `explain("executionStats")` on dashboard/job/storyboard queries.

#### 1D. User Preferences, Voice Presets & Projects API
- [x] `P1-20` **Implement `GET /api/v1/me`** — Implemented in [me.route.ts](apps/api/src/routes/me.route.ts) returning `{ data: { id, email, name, preferences: { defaultVoicePresetId, timezone } }, meta: { requestId } }`; verified no sensitive fields exposed.
- [ ] `P1-21` **Implement `PATCH /api/v1/me/preferences`** — Validate voice preset against configured presets and validate IANA timezone (default fallback `Asia/Kolkata`); apply to new projects only.
- [ ] `P1-22` **Implement `GET /api/v1/voice-presets` & `GET /api/v1/voice-presets/{presetId}/preview`** — Serve only the 2 verified Indian English (male/female) presets and authorized/static preview audio.
- [ ] `P1-23` **Implement `POST /api/v1/projects` & `GET /api/v1/projects`** — Validate trimmed title (1–120 chars), owner-scoped cursor-paginated list, optional status filter using derived dashboard state priority.
- [ ] `P1-24` **Implement `GET /api/v1/projects/{projectId}` & `PATCH /api/v1/projects/{projectId}`** — Return project with derived summary and active pointers; allow updating permitted draft metadata only.
- [ ] `P1-25` **Implement `DELETE /api/v1/projects/{projectId}`** — Immediately revoke access, initiate safe cancellation/resolution of active local work, and schedule cleanup of owned media assets after in-flight work resolves.

#### 1E. Conversations, Ideas, Brainstorming & Storyboards
- [ ] `P1-26` **Implement Gemini provider adapter (`apps/api/src/modules/providers/gemini` / shared)** — Server-side SDK wrapper with timeouts, bounded retries, prompt-injection safeguards (treat notes as untrusted data), no hidden reasoning persistence, and strict Zod output parsing + bounded repair attempt.
- [ ] `P1-27` **Define strict structured storyboard Zod schema** — Title, audience, learning objective, `language: "en"`, `estimatedDurationSeconds`, `voice` snapshot, 1–20 scenes (target 6–10) with stable `sceneId`, `order`, `heading`, `narration`, `visual.pattern`, validated `parameters`, and `animationCues` referencing valid scene targets. No executable code allowed.
- [ ] `P1-28` **Implement `POST /api/v1/projects/{projectId}/brainstorms`** — Validate `interest` (≤ 2,000 chars) & `audienceContext` (≤ 2,000 chars), persist operation & messages, return `202 Accepted` with `operationId`; worker returns 3–5 suggestions (title, angle, takeaway).
- [ ] `P1-29` **Implement `POST /api/v1/projects/{projectId}/storyboards`** — Require `Idempotency-Key`, validate `topic` (≤ 2,000), `audienceContext` (≤ 2,000), `referenceNotes` (≤ 20,000), `voicePresetId`; persist operation, return `202 Accepted`, worker generates & validates new `DRAFT` storyboard version.
- [ ] `P1-30` **Implement `GET /api/v1/operations/{operationId}`** — Owner-scoped polling returning status, safe error, and result reference (`storyboardVersionId` or brainstorm `suggestions`).
- [ ] `P1-31` **Implement `GET /api/v1/projects/{projectId}/storyboards` & `GET /api/v1/projects/{projectId}/storyboards/{versionId}`** — List versions and read exact version snapshot (plus `GET /conversations` if kept in OpenAPI).
- [ ] `P1-32` **Implement `PATCH /api/v1/projects/{projectId}/storyboards/{versionId}/draft`** — Autosave/edit mutable draft fields only; reject `APPROVED`/`SUPERSEDED` versions with `409 CONFLICT` and detect stale edits.
- [ ] `P1-33` **Implement `POST /api/v1/projects/{projectId}/storyboards/{versionId}/revisions`** — Target exact `baseVersionId`, interpret global or scene-specific revision via Gemini, validate full candidate storyboard, insert **new** `DRAFT` version (`parentVersionId` set) without mutating base version, return `202 Accepted`.
- [ ] `P1-34` **Implement `POST /api/v1/projects/{projectId}/storyboards/{versionId}/approval`** — Atomic conditional transition `DRAFT → APPROVED`; reject stale/invalid/saving versions with `409 CONFLICT`; record `approvedBy`, `approvedAt`, and `contentHash` to lock immutable input.

#### 1F. Durable Jobs & Background Worker Framework
- [ ] `P1-35` **Select & implement concrete `JobDispatcher` / `JobConsumer`** — Replace `NoopJobDispatcher` and `PlaceholderJobConsumer` with the chosen durable queue/polling implementation so work persists across API/worker restarts and browser closure.
- [ ] `P1-36` **Implement worker lease, claim & heartbeat recovery** — Atomic `QUEUED → RUNNING` claim with `claimId`, lease expiry, heartbeat, and safe reclaim after worker crash.
- [ ] `P1-37` **Implement `POST /api/v1/projects/{projectId}/generation-jobs`** — Require `Idempotency-Key`, verify exact owned `APPROVED` storyboard, atomically claim `projects.activeGenerationJobId` (1 active pipeline per project), pin storyboard hash & resolved voice/model IDs, persist before dispatch, return `202 Accepted` (`status: "QUEUED"`, `stage: "PREPARING_SCENES"`, `progressPercent: null`).
- [ ] `P1-38` **Implement `GET /api/v1/generation-jobs/{jobId}`** — Owner-scoped job status, current stage, `stageHistory`, safe errors, cancellation flag, and `resultVideoVersionId`.
- [ ] `P1-39` **Implement `POST /api/v1/generation-jobs/{jobId}/cancel`** — Cooperative cancellation (`CANCEL_REQUESTED → CANCELLED` checked between stages); release project slot safely; never delete previous valid video.
- [ ] `P1-40` **Implement `POST /api/v1/generation-jobs/{jobId}/retry`** — Allow retrying safe retryable failures only with bounded attempt budget and artifact reuse where valid.
- [ ] `P1-41` **Implement internal worker callback boundary (`POST /api/v1/internal/v1/jobs/{jobId}/events`)** — Service-to-service auth (not browser session), replay/event-ID deduplication, claim verification, legal transition enforcement, never trust callback-supplied `ownerId`.
- [ ] `P1-42` **Implement worker stage orchestrator & error classification** — Distinguish transient retryable failures from permanent validation/auth/policy failures; apply bounded backoff and persist stage checkpoints.

#### 1G. Deepgram TTS/STT, Timeline & Captions
- [ ] `P1-43` **Implement `PREPARING_SCENES` processor** — Convert approved storyboard scenes into validated renderer-ready scene manifest and verify supported patterns/assets.
- [ ] `P1-44` **Implement Deepgram TTS adapter (`CREATING_NARRATION`)** — Synthesize narration per scene/script with selected verified Indian English preset; keep approved script separate from pronunciation normalization; verify audio is non-empty, non-truncated, and playable; upload audio asset to private object storage.
- [ ] `P1-45` **Implement Deepgram STT adapter (`TIMING_CAPTIONS`)** — Transcribe generated TTS audio to extract word-level start/end timestamps; validate monotonic timestamps and non-empty alignment; store alignment artifact.
- [ ] `P1-46` **Implement transcript-to-script reconciliation** — Compare STT words against approved narration (acronyms, names, numbers, technical terms); flag material mismatches without silently changing spoken meaning; preserve approved spelling for captions.
- [ ] `P1-47` **Implement caption grouping & safe-area formatter** — Group words into readable phrases (max 2 lines), retain punctuation, separate caption-display corrections from narration, validate safe-area wrapping.
- [ ] `P1-48` **Implement timeline builder** — Combine measured audio duration, word timestamps, scene durations, transitions, holds, and phrase-triggered animation cues; validate total duration is 60–90 seconds inclusive (flag/reject out-of-range without speeding up audio unnaturally).

#### 1H. Remotion Rendering & Output Validation
- [ ] `P1-49` **Build minimal editorial visual system tokens in `apps/renderer`** — Light neutral background (`#F7F6F2` / `#FFFFFF`), dark text (`#202033`), restrained accent (`#7167F5` / `#EEECFF`), consistent stroke weights, typography, phone-size readability, and reserved caption safe zone.
- [ ] `P1-50` **Implement all 8 reusable Remotion motion-graphics patterns** — `TITLE_HOOK`, `LABELED_DIAGRAM`, `PROCESS_FLOW`, `COMPARISON`, `TIMELINE`, `CHART` (only factual/illustrative labeled data), `STEP_SEQUENCE`, `TAKEAWAY` with progressive disclosure driven by animation cues.
- [ ] `P1-51` **Implement main explainer composition & audio/caption sync** — Compose scenes, transitions, narration audio track, and high-contrast `CaptionLayer` (max 2 lines, safe margins, zero overlap with key labels).
- [ ] `P1-52` **Integrate Remotion renderer execution (`RENDERING_VIDEO`)** — Execute headless render in isolated worker (restricted file/network access) producing 1080×1920 @ 30 FPS MP4 (H.264/AAC profile) plus thumbnail.
- [ ] `P1-53` **Implement output validator (`VALIDATING_OUTPUT`)** — Verify file readability/integrity, MP4 H.264/AAC, 1080×1920 (9:16), 30 FPS, duration 60–90s inclusive, audio presence/sync, captions present & inside safe bounds.
- [ ] `P1-54` **Implement revision classification & artifact reuse** — Reuse valid narration/alignment/assets for pure visual or caption-display revisions; invalidate audio/timing/render on voice or spoken-word changes; require storyboard re-approval on story/narration changes.
- [ ] `P1-55` **Unit & integration tests for timeline, captions, patterns & validator** — Cover timing monotonicity, mismatch handling, duration bounds, invalid scene rejection, and failed render preserving prior valid video.

#### 1I. Private Object Storage, Video Versions & Export
- [ ] `P1-56` **Implement AWS private object storage adapter** — Upload/read/delete using owner/project/version-scoped non-guessable keys (`users/{ownerId}/projects/{projectId}/...`), checksum SHA-256, content-type, byte size; never make buckets public or persist signed URLs in MongoDB.
- [ ] `P1-57` **Implement `GET /api/v1/assets/{assetId}/access`** — Check session ownership and project access before returning short-lived authorized URL.
- [ ] `P1-58` **Implement `GET /api/v1/projects/{projectId}/videos` & `GET /api/v1/projects/{projectId}/videos/{videoVersionId}`** — Return version metadata, storyboard reference, voice/model IDs, and validation summary.
- [ ] `P1-59` **Implement `POST /api/v1/projects/{projectId}/videos/{videoVersionId}/approval`** — Allow approving only owned, validated `READY_FOR_REVIEW` version; mark `APPROVED` (immutable) and preserve previous versions.
- [ ] `P1-60` **Implement `GET /api/v1/projects/{projectId}/videos/{videoVersionId}/download`** — Short-lived authorized MP4 download (must work with zero Instagram connection).
- [ ] `P1-61` **Implement missing-media regeneration path** — If an object-storage artifact is missing/corrupt, surface clear action to regenerate a new reviewable version from saved storyboard data.
- [ ] `P1-62` **End-to-end storage & authorization tests** — Verify cross-user asset/video URLs return `404 RESOURCE_NOT_FOUND` and expired URLs stop working.

#### 1J. Frontend Studio UI (`apps/web` — Parcel 2 + React + Tailwind)
- [x] `P1-63` **Build API client, auth context & cache isolation** — Implemented `auth-client.ts` (`better-auth/react`, `credentials: 'include'`), `useSession.ts` (clears TanStack Query cache on sign-out), `ProtectedRoute.tsx`, and `services/me.ts`.
- [x] `P1-64` **Build Sign-In screen** — Built split-screen Aivelo studio `SignInPage.tsx` & `SignInForm.tsx` with `Work email` input (no hardcoded personal email), password visibility toggle, validation, loading & safe error states, zero public sign-up.
- [~] `P1-65` **Build Dashboard & Project Library** — Creative Studio UI built matching Stitch screen (`AppLayout.tsx` sidebar/top bar, `DashboardPage.tsx` hero, Instagram Phase 2 card, working filter tabs/search/sort, 6 editorial SVG preview cards); currently displays clearly labeled preview data (`sampleProjects.ts`) pending `GET /api/v1/projects` (`P1-23`).
- [ ] `P1-66` **Build 4-step Project Workspace shell** — Persistent step indicator (`Idea → Storyboard → Video → Publish`), autosave indicator (`Saving` / `Saved` / `Save failed`), expandable revision panel, access to last successful version during re-generation.
- [ ] `P1-67` **Build Step 1 — Idea & Voice screen** — Topic (2,000 char limit), audience context, pasted reference notes (20,000 char limit), optional Gemini brainstorm panel (3–5 suggestions), Indian English Male/Female voice selector with preview audio, `Create storyboard` action.
- [ ] `P1-68` **Build Step 2 — Combined Storyboard Review & Revision screen** — Scene cards (number, purpose, narration, visual pattern/description, representative schematic preview, estimated duration, limitations), collapsible full narration read-through, inline edit with 1s debounced autosave, flush before approve/navigate, offline/conflict warnings, conversational revision chat, `Approve & generate video` button.
- [ ] `P1-69` **Build Step 3A — Generation Progress screen** — Durable polling of `GET /generation-jobs/{jobId}`, display the 5 real stages (no fake percentages), browser-close resume behavior, cancel action, safe retry for retryable failures.
- [ ] `P1-70` **Build Step 3B — Video Preview, Revision & Export screen** — HTML5 player (play/pause, seek, volume), visible captions, actual duration, caption/visual/narration revision input, `Approve video`, and `Download MP4` action.
- [ ] `P1-71` **Build Settings screen** — Default voice preset, timezone selector (saved → browser → `Asia/Kolkata` fallback), account/session sign-out.
- [ ] `P1-72` **Accessibility & responsive QA for Phase 1 screens** — Keyboard navigation, focus states, labels, screen-reader announcements, phone-size review/download usability, high-contrast captions.

#### 1K. API Docs, CI/CD & AWS Benchmarking
- [ ] `P1-73` **Generate Swagger UI from `Aivelo_OpenAPI_v1.0.yaml` & validate in CI** — Keep OpenAPI JSON/YAML authoritative; verify `Aivelo_Postman_Collection_v1.0.json` stays aligned.
- [ ] `P1-74` **Update GitHub Actions CI pipeline** — Run install, build, typecheck, lint, format check, unit/integration tests, and OpenAPI validation on PRs/pushes.
- [ ] `P1-75` **Benchmark Remotion rendering & provider latency on AWS-hosted compute** — Measure median & p95 generation/render times, RAM/CPU needs, and concurrency limits.
- [ ] `P1-76` **Finalize AWS topology & ADR** — Document selected compute, queue, private S3 bucket, networking, secrets management, and logging/monitoring setup.
- [ ] `P1-77` **Deploy internal Phase 1 environment via GitHub Actions** — Deploy web, API, worker, renderer, and verify end-to-end hosted generation survives browser closure.

**Phase 1 Exit Gate:** Approved internal users can sign in, create/brainstorm/revise/approve storyboards, generate validated 60–90s MP4s in the background, preview/approve/download, with strict user isolation and previous-video preservation.

---

### Phase 2 — Instagram Delivery

*(Do not start coding publishing flows until Phase 1 exit gate produces immutable, approved MP4 versions in private object storage.)*

#### 2A. Meta App Setup & OAuth Connection
- [ ] `P2-01` **Configure Meta developer app & secrets** — Verify current Meta Instagram Login product, API version, required permissions, eligible test accounts, callback URL allowlist, and configure `META_*` + `TOKEN_ENCRYPTION_KEY` server-side.
- [ ] `P2-02` **Create Phase 2 MongoDB collections & indexes** — `oauthStates` (unique `stateHash`, TTL `expiresAt`), `instagramConnections` (unique `ownerId`, partial unique `(provider, instagramUserId)` while `CONNECTED`), `publishIntents` (unique `(ownerId, idempotencyKey)`), `schedules` (due-worker index).
- [ ] `P2-03` **Implement token encryption & Meta adapter** — Encrypt/decrypt authorization credentials at rest (key outside MongoDB, keyVersion tracked); never expose tokens/ciphertext to browser or logs.
- [ ] `P2-04` **Implement `POST /api/v1/integrations/instagram/connections`** — Require auth, generate cryptographically strong single-use OAuth state bound to user/session, persist `stateHash` in `oauthStates`, return Meta authorization URL.
- [ ] `P2-05` **Implement `GET /api/v1/integrations/instagram/callback`** — Atomically consume & validate state/expiry/session binding, exchange code server-side, check account eligibility & permissions, reject duplicate Instagram account across users without leaking the other user's identity, store encrypted connection, redirect safely.
- [ ] `P2-06` **Implement `GET /api/v1/integrations/instagram/connection`** — Return own connection status, account identity, eligibility, expiry state (never tokens).
- [ ] `P2-07` **Implement `DELETE /api/v1/integrations/instagram/connection`** — Warn/pause pending schedules, do not silently redirect schedules, mark disconnected.

#### 2B. Immediate Publishing & Outcome Reconciliation
- [ ] `P2-08` **Implement suggested caption generation (optional helper)** — Editable caption from approved storyboard; validate current Meta caption/media constraints.
- [ ] `P2-09` **Implement `POST /api/v1/projects/{projectId}/publish-intents`** — Require `Idempotency-Key`, verify owned `APPROVED` video, owned `CONNECTED` eligible account, explicit confirmation; persist immutable payload (`videoVersionId`, `videoAssetId`, `videoContentHash`, `instagramConnectionId`, `caption`) before dispatch; return `202 Accepted`.
- [ ] `P2-10` **Implement `GET /api/v1/publish-intents/{publishIntentId}`** — Owner-scoped status (`QUEUED`, `CLAIMED`, `PUBLISHING`, `PUBLISHED`, `FAILED`, `OUTCOME_UNKNOWN`, `NEEDS_ATTENTION`), safe error, and confirmed Meta `mediaId`/`permalink`.
- [ ] `P2-11` **Implement publishing worker execution** — Atomic worker claim, refresh/generate short-lived media URL readable by Meta ingestion window, create media container, poll processing completion, publish, confirm result.
- [ ] `P2-12` **Handle `OUTCOME_UNKNOWN` & duplicate-post prevention** — On ambiguous timeout after submission, persist `OUTCOME_UNKNOWN` and block blind retries.
- [ ] `P2-13` **Implement `POST /api/v1/internal/v1/publish-intents/{publishIntentId}/reconcile`** — Service-authenticated reconciliation endpoint querying/recording Meta evidence (`OUTCOME_UNKNOWN → PUBLISHED | FAILED | NEEDS_ATTENTION`).
- [ ] `P2-14` **Handle token expiry/revocation during publish** — Transition connection to `EXPIRED`/`REVOKED`/`REAUTHORIZATION_REQUIRED`, halt submission, surface reconnect action.

#### 2C. Scheduling, Atomic Claim/Cancel & Expiry
- [ ] `P2-15` **Implement `POST /api/v1/projects/{projectId}/schedules`** — Require `Idempotency-Key`, validate approved video & eligible connection, reject past times (proposed 5-min minimum lead time), validate DST gaps/ambiguities, store UTC `scheduledAt` + original IANA `timezone`, pin exact immutable payload.
- [ ] `P2-16` **Implement `GET /api/v1/schedules` & `GET /api/v1/schedules/{scheduleId}`** — Owner-scoped list and detail view with local timezone display.
- [ ] `P2-17` **Implement `PATCH /api/v1/schedules/{scheduleId}` (reschedule)** — Atomic update allowed only while `status = SCHEDULED` before claim; reject post-claim updates with `409 CONFLICT`.
- [ ] `P2-18` **Implement `DELETE /api/v1/schedules/{scheduleId}` (cancel)** — Atomic conditional transition `SCHEDULED → CANCELLED`; if worker claim wins, return conflict/current status.
- [ ] `P2-19` **Implement due-schedule worker claim & dispatch** — Atomic compare-and-set claim (`status = SCHEDULED`, `scheduledAt <= now`), recheck authorization & asset availability, execute publish flow with same reconciliation guarantees.
- [ ] `P2-20` **Implement missed/late schedule policy** — Enforce bounded recovery window (proposed 15 min); mark `PAUSED`/`NEEDS_ATTENTION` beyond window so nothing posts unexpectedly late.
- [ ] `P2-21` **Implement token-expiry pause & explicit replace-version flow** — Pause future schedules on disconnect/expiry; keep old pinned version untouched when a project creates a new video unless creator explicitly confirms replacement.

#### 2D. Frontend Publishing & Scheduling UI
- [ ] `P2-22` **Build Instagram Connection & Settings UI** — Disconnected/connecting/connected/ineligible/expired/revoked states, Connect/Reconnect button, disconnect confirmation warning about pending schedules.
- [ ] `P2-23` **Build Step 4 — Publish screen** — Final approved video preview, destination account identity, thumbnail preview, editable caption, explicit `Post now` confirmation modal, live status (`Publishing`, `Published` + permalink, `Failed`, `Outcome unknown`, `Needs attention`), and `Download` button.
- [ ] `P2-24` **Build Schedule modal & `/scheduled` screen** — Date/time picker, explicit timezone label, scheduled list, reschedule/cancel actions gated by state, race-conflict messaging.
- [ ] `P2-25` **Wire Phase 2 dashboard filters & derived status priority** — `OUTCOME_UNKNOWN` → `PUBLISHING` → `SCHEDULED` → `GENERATING` → `READY_FOR_REVIEW` → `DRAFT` → `APPROVED` → `Start creating`.

**Phase 2 Exit Gate:** Approved users can connect their own eligible Instagram account, publish approved videos immediately, schedule/reschedule/cancel atomically, handle auth expiry safely, and reconcile uncertain outcomes with zero duplicate posts.

---

### Phase 3 — Internal V1 Verification & Acceptance

- [ ] `P3-01` **Create 20+ topic representative evaluation set** — Cover processes, comparisons, timelines/sequences, abstract ideas, factual/illustrative charts, and difficult text (acronyms, names, large numbers, units, math notation), plus deliberately broad/contradictory/oversized inputs.
- [ ] `P3-02` **Quality & pacing review (both Indian English voices)** — Verify narration clarity, pronunciation, motion-graphics relevance, ~200 ms cue/caption sync, safe-area phone readability, and strict 60–90s duration.
- [ ] `P3-03` **Measure PRD evaluation metrics** — Record actual usable-output rate (target ≥ 80% within ≤ 2 revisions), hands-on time (target ≤ 10 min median), generation success (target ≥ 95%), and median/p95 latency. *(Mark unmeasured metrics honestly as not yet verified.)*
- [ ] `P3-04` **Two-user isolation & negative authorization suite** — Prove User A cannot list/read/modify/download User B's projects, conversations, storyboards, jobs, events, media assets, Instagram connection, publish intents, or schedules.
- [ ] `P3-05` **Security & secret-leak audit** — Verify approved-email allowlist, session expiry/sign-out, OAuth state one-time binding, zero tokens/secrets in browser responses or logs, short-lived signed URL expiration, and prompt-injection handling on reference notes.
- [ ] `P3-06` **Workflow & version immutability suite** — Prove storyboard approval gates generation, approved storyboards/videos cannot be mutated in place, failed renders preserve latest good video, and schedules remain pinned across project edits.
- [ ] `P3-07` **Worker restart, retry & failure-injection suite** — Close browser mid-stage, restart worker mid-job, inject Gemini malformed output, Deepgram transient timeout, STT mismatch, render crash, invalid output duration, double-click idempotency replay, and cooperative cancellation.
- [ ] `P3-08` **Publishing correctness & reconciliation tests** — Test OAuth cancel/deny, ineligible account, confirmed test post, known failure, simulated timeout-after-submit (`OUTCOME_UNKNOWN` reconciled with zero duplicates), and cross-user duplicate IG account rejection.
- [ ] `P3-09` **Scheduling & timezone edge-case tests** — Past-time rejection, UTC storage + IANA display, DST gap/overlap handling, reschedule/cancel before claim, atomic cancel-vs-claim race, expired token pause, missed window recovery, and scheduler restart recovery.
- [ ] `P3-10` **Accessibility & mobile review QA** — Verify keyboard nav, focus, labels, screen reader output, and mobile preview/download usability.
- [ ] `P3-11` **Operational readiness & runbook check** — Confirm CI green, secrets outside Git, correlated API/worker logs, alert/escalation visibility for unknown publishes & job failures, and zero duplicate work on redeployment.
- [ ] `P3-12` **End-to-end founder & team member acceptance runs** — Complete full 4-step workflows on separate internal accounts.
- [ ] `P3-13` **Internal V1 sign-off** — Record test evidence, known limitations, deferred items, and product-owner sign-off.

---

## 5. API Endpoint Coverage Tracker (`/api/v1`)

| Method | Path | Phase | Status | Notes |
|---|---|---|---|---|
| `GET` | `/health` | 0 | `[x]` Done | Verified HTTP `200`, `checks.database: "connected"` |
| `GET` | `/me` | 1D | `[x]` Done | Verified via `auth.test.ts` (returns `{ data, meta }`, blocks unauth/revoked) |
| `PATCH` | `/me/preferences` | 1D | `[ ]` Not Started | |
| `GET` | `/projects` | 1D | `[ ]` Not Started | |
| `POST` | `/projects` | 1D | `[ ]` Not Started | |
| `GET` | `/projects/{projectId}` | 1D | `[ ]` Not Started | |
| `PATCH` | `/projects/{projectId}` | 1D | `[ ]` Not Started | |
| `DELETE` | `/projects/{projectId}` | 1D | `[ ]` Not Started | |
| `GET` | `/projects/{projectId}/conversations` | 1E | `[!]` Decision Pending | In API Design doc; missing from OpenAPI JSON |
| `POST` | `/projects/{projectId}/brainstorms` | 1E | `[ ]` Not Started | `202 Accepted` |
| `GET` | `/projects/{projectId}/storyboards` | 1E | `[ ]` Not Started | |
| `POST` | `/projects/{projectId}/storyboards` | 1E | `[ ]` Not Started | `202 Accepted`, `Idempotency-Key` |
| `GET` | `/projects/{projectId}/storyboards/{versionId}` | 1E | `[ ]` Not Started | |
| `POST` | `/projects/{projectId}/storyboards/{versionId}/revisions` | 1E | `[ ]` Not Started | `202 Accepted` |
| `PATCH` | `/projects/{projectId}/storyboards/{versionId}/draft` | 1E | `[ ]` Not Started | Draft only; `409` if approved |
| `POST` | `/projects/{projectId}/storyboards/{versionId}/approval` | 1E | `[ ]` Not Started | Immutable lock |
| `GET` | `/voice-presets` | 1D | `[ ]` Not Started | Only 2 verified Indian English presets |
| `GET` | `/voice-presets/{presetId}/preview` | 1D | `[ ]` Not Started | |
| `GET` | `/operations/{operationId}` | 1E | `[ ]` Not Started | Async poll |
| `POST` | `/projects/{projectId}/generation-jobs` | 1F | `[ ]` Not Started | `202 Accepted`, `Idempotency-Key` |
| `GET` | `/generation-jobs/{jobId}` | 1F | `[ ]` Not Started | |
| `POST` | `/generation-jobs/{jobId}/cancel` | 1F | `[ ]` Not Started | Cooperative |
| `POST` | `/generation-jobs/{jobId}/retry` | 1F | `[ ]` Not Started | Safe retryable only |
| `GET` | `/projects/{projectId}/videos` | 1I | `[ ]` Not Started | |
| `GET` | `/projects/{projectId}/videos/{videoVersionId}` | 1I | `[ ]` Not Started | |
| `POST` | `/projects/{projectId}/videos/{videoVersionId}/approval` | 1I | `[ ]` Not Started | Validated outputs only |
| `GET` | `/projects/{projectId}/videos/{videoVersionId}/download` | 1I | `[ ]` Not Started | No IG required |
| `GET` | `/assets/{assetId}/access` | 1I | `[ ]` Not Started | Short-lived authorized URL |
| `POST` | `/integrations/instagram/connections` | 2A | `[ ]` Not Started | Start OAuth |
| `GET` | `/integrations/instagram/callback` | 2A | `[ ]` Not Started | OAuth callback |
| `GET` | `/integrations/instagram/connection` | 2A | `[ ]` Not Started | |
| `DELETE` | `/integrations/instagram/connection` | 2A | `[ ]` Not Started | |
| `POST` | `/projects/{projectId}/publish-intents` | 2B | `[ ]` Not Started | `202 Accepted`, `Idempotency-Key` |
| `GET` | `/publish-intents/{publishIntentId}` | 2B | `[ ]` Not Started | |
| `POST` | `/projects/{projectId}/schedules` | 2C | `[ ]` Not Started | `Idempotency-Key` |
| `GET` | `/schedules` | 2C | `[ ]` Not Started | |
| `GET` | `/schedules/{scheduleId}` | 2C | `[ ]` Not Started | |
| `PATCH` | `/schedules/{scheduleId}` | 2C | `[ ]` Not Started | Pre-claim only |
| `DELETE` | `/schedules/{scheduleId}` | 2C | `[ ]` Not Started | Atomic cancel |
| `POST` | `/internal/v1/jobs/{jobId}/events` | 1F | `[ ]` Not Started | Service auth only |
| `POST` | `/internal/v1/publish-intents/{publishIntentId}/reconcile` | 2B | `[ ]` Not Started | Service auth only |

---

## 6. MongoDB Collections Tracker (`aivelo` database)

| Collection | Phase | Schema & Indexes | Notes |
|---|---|---|---|
| Better Auth collections (`user`, `session`, `account`, `verification`) | 1B | `[ ]` Not Started | Confirm names & ID type from installed `better-auth` |
| `projects` | 1C | `[ ]` Not Started | Owner-scoped pointers + atomic active job slot |
| `conversations` | 1C | `[ ]` Not Started | |
| `conversationMessages` | 1C | `[ ]` Not Started | Append-only |
| `operations` | 1C | `[ ]` Not Started | Brainstorm/storyboard/revision polling |
| `storyboardVersions` | 1C | `[ ]` Not Started | Unique `(projectId, version)`, immutable when `APPROVED` |
| `generationJobs` | 1C | `[ ]` Not Started | Partial unique active job guard, idempotency |
| `assets` | 1C | `[ ]` Not Started | Metadata & S3 object key only (no binaries) |
| `videoVersions` | 1C | `[ ]` Not Started | Validation & approval snapshot |
| `idempotencyRecords` | 1C | `[ ]` Not Started | Unique `(ownerId, scope, key)`, TTL index |
| `operationEvents` | 1C | `[ ]` Not Started | Lightweight append-only audit/diagnostics |
| `oauthStates` | 2A | `[ ]` Not Started | Single-use `stateHash`, TTL index |
| `instagramConnections` | 2A | `[ ]` Not Started | Unique `ownerId`, encrypted credentials |
| `publishIntents` | 2B | `[ ]` Not Started | Immutable payload, reconciliation state |
| `schedules` | 2C | `[ ]` Not Started | UTC + IANA timezone, atomic claim/cancel |

---

## 7. Explicitly Out of Scope for Internal V1

Do **not** build these in V1:
- Public registration, organizations, team collaboration, shared workspaces, shared Instagram destinations
- Billing, subscriptions, credits, user-facing API cost dashboards
- Analytics dashboard, brand kit, theme editor, custom logos
- Full timeline / frame-by-frame editor, PDF/video uploads, open-web research/scraping
- Hindi / Hinglish / multilingual output, voice cloning, AI avatars, background music
- Multiple aspect ratios, other social platforms, Instagram Stories/carousels, bulk/unattended generation
- Dedicated backup/restore, disaster recovery, or complex retention-policy engine

---

## 8. Recommended Next Step

1. **`P0-03` — Clean up environment configuration** (fix `Deepgram_API_KEY` → `DEEPGRAM_API_KEY`, clarify `ELEVENLABS_*`, verify env schemas), and immediately verify **`P0-04` (Gemini)** and **`P0-05` (Deepgram TTS/STT)**, **OR**
2. Jump straight into **`P1-01` & `P1-02`** (align shared enums, OpenAPI contract, and API response/error envelopes) before implementing **`P1-08` Better Auth**.

---

## 9. Progress Update Log

| Date | Tasks Updated | Summary |
|---|---|---|
| 2026-12-05 | `P0-01` | Initial monorepo setup, workspace tooling, CI skeleton, and scaffolds completed (see [AGENT.md](AGENT.md)). |
| 2026-12-22 | `P0-02` | Verified real Node.js → MongoDB Atlas (`aivelo`) connection & ping `{ ok: 1 }`, added guarded Windows loopback DNS fallback in [database.ts](apps/api/src/config/database.ts), gated server startup on DB connect, verified `/api/v1/health` (`200 ok`), build, typecheck, and unit tests (`2/2`). |
| 2026-12-23 | `P1-65` (UI) | Built **Aivelo Dashboard - Creative Studio** using Stitch `Aivelo Video Engine` tokens (`Plus Jakarta Sans`, sidebar shell, top bar, hero, Instagram Phase 2 card, filter pills/search/sort, 6 geometric SVG thumbnail cards). Verified `@aivelo/web` typecheck, tests (`3/3`), and Parcel build. |
| 2026-12-23 | `P1-08`–`P1-10`, `P1-12`, `P1-20`, `P1-63`, `P1-64` | Implemented Phase 1 Better Auth (`1.7.29`) backend + MongoDB adapter, allowlist enforcement, `requireAuth`, `GET /api/v1/me`, internal provisioning script, React Sign-In UI (matching reference layout with `Work email`), `ProtectedRoute`, sign-out cache clear, and `docs/AUTHENTICATION.md`. Verified API build/typecheck/tests (`13/13`), web typecheck/tests (`3/3`), and Parcel production build. |
| 2026-12-23 | Planning | Read all PRD, System Design, API Design, OpenAPI, MongoDB Database Design, Workflow & State Design, Phase 1, and Phase 2/3 docs; audited existing code scaffolds; created `PROJECT_STATUS.md`. |
