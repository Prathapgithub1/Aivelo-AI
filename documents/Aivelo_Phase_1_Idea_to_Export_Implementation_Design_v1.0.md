# Aivelo — Phase 1: Idea to Export
## Implementation Design Specification

**Version:** 1.0  
**Date:** December 1, 2026  
**Status:** Proposed implementation blueprint  
**Scope:** Internal V1 — authenticated creator can create, revise, generate, review, approve and download an educational explainer video.

---

## 1. Purpose

This document translates Aivelo's agreed Phase 1 — **Idea to Export** — from the System Design into an implementation-ready plan. It defines the backend/frontend workstreams, service boundaries, request-to-worker flow, data ownership, validation, recovery, test strategy and phase exit criteria.

This is a logical implementation specification. It does not claim that code, infrastructure or provider integrations have already been deployed.

## 2. Source alignment and scope

This design follows:
- Aivelo PRD v2.1
- Aivelo System Design v1.0
- Aivelo API Design Specification v1.0
- Aivelo MongoDB Database Design v1.0
- Aivelo Workflow & State Design v1.0

### Included in Phase 1

- Better Auth sign-in and approved-email access control
- Private per-user workspace and project dashboard
- Project creation, listing, opening, renaming and deletion
- Idea/topic entry, optional notes and optional brainstorming
- Gemini storyboard creation and conversational revision
- Combined script/storyboard review and explicit approval
- Background generation job orchestration
- Deepgram TTS narration and Deepgram STT word-level timing
- Caption/timeline construction
- Remotion rendering on AWS-hosted compute
- Output validation, preview and download
- Autosave, durable operation state, retry/recovery and previous-output preservation
- User preferences for voice preset and timezone
- Private object storage and authorized media access
- Internal deployment and basic operational logging

### Explicitly excluded from Phase 1

- Meta/Instagram OAuth, publishing, scheduling and reconciliation (Phase 2)
- Public signup, shared workspaces, team collaboration and roles
- Billing, subscriptions, credits and user-facing cost tracking
- Analytics dashboard, brand kit, theme editor and full timeline editor
- Bulk/unattended generation, other social platforms, Stories and carousels
- AI avatars, voice cloning, background music, Hindi/Hinglish and multiple aspect ratios
- Dedicated backup/DR platform or sophisticated retention engine

## 3. Phase 1 outcome

An approved internal user can:

1. Sign in and access only their own workspace.
2. Create a project and enter a topic with optional teaching notes.
3. Optionally brainstorm ideas with Gemini.
4. Generate a structured storyboard and review script + scenes together.
5. Request revisions without mutating approved versions.
6. Approve an exact storyboard version.
7. Start video generation and leave the browser while processing continues.
8. Return to see durable stage/job status.
9. Preview the generated video and synchronized captions.
10. Request supported revisions, review the replacement and approve the exact video version.
11. Download a validated 1080 × 1920 MP4.

## 4. Product and technical constraints

| Area | Phase 1 baseline |
|---|---|
| Audience | Founder and approved team members only |
| Workspace | One private workspace per user |
| Ownership | One owner per project; no cross-user sharing |
| Frontend | React |
| Backend | Node.js + Express |
| Authentication | Better Auth; email/password and approved-email allowlist |
| Database | MongoDB |
| Planning | Google Gemini; initial model configured server-side and replaceable |
| Narration | Deepgram TTS |
| Timing | Deepgram STT on generated audio |
| Rendering | Remotion |
| Media storage | Private AWS object storage; exact service selected during implementation |
| Output | MP4, vertical 9:16, 1080 × 1920, initially 30 fps |
| Duration | Target 60–90 seconds |
| Language/voice | English; curated Indian English male/female presets |
| Visual system | Minimal editorial motion graphics; eight reusable patterns |
| Background music | Not included |
| Architecture | Modular monolith + background worker; no premature microservices |

Exact Gemini/Deepgram model and voice IDs, AWS compute/queue/storage choices, worker sizing and concurrency must be verified during implementation and prototype benchmarks. Do not hardcode unverified provider IDs or invent AWS service decisions.

## 5. Logical architecture

```mermaid
flowchart LR
  UI[React application] --> API[Express API]
  API --> AUTH[Better Auth]
  API --> DB[(MongoDB)]
  API --> OBJ[Private object storage]
  API --> Q[Durable job dispatch]
  Q --> W[Background worker]
  W --> DB
  W --> GEM[Gemini adapter]
  W --> TTS[Deepgram TTS]
  W --> STT[Deepgram STT]
  W --> TL[Timeline builder]
  W --> REM[Remotion renderer]
  W --> OBJ
  UI -->|authorized preview/download| API
```

The diagram is logical. The queue, worker deployment and AWS service topology remain implementation decisions based on measured pipeline needs.

### Backend modules

| Module | Responsibility |
|---|---|
| Auth/access | Better Auth integration, approved-user check, session-derived identity |
| User preferences | Voice preset and timezone |
| Projects | Owner-scoped CRUD and project metadata |
| Conversations | Store user prompts, assistant results and revision history |
| Brainstorming | Gemini idea generation |
| Storyboards | Structured output validation, versioning, approval |
| Operations | Durable async operation lifecycle and polling result |
| Generation | Job creation, stage orchestration, checkpoints and retries |
| Provider adapters | Gemini, Deepgram TTS/STT wrappers |
| Timeline | Caption grouping and scene/animation timing |
| Rendering | Remotion input preparation and render execution |
| Assets | Object metadata, upload/store, signed access and cleanup hooks |
| Video versions | Validation, review readiness, approval and download |

These are modules within one backend codebase, not independent microservices.

## 6. End-to-end Phase 1 workflow

```mermaid
flowchart TD
  A[Sign in] --> B[Dashboard]
  B --> C[Create project]
  C --> D[Enter idea and optional notes]
  D --> E{Brainstorm?}
  E -->|Yes| F[Gemini brainstorm]
  E -->|No| G[Create storyboard]
  F --> G
  G --> H[Validate and save draft version]
  H --> I[Review script and storyboard]
  I --> J{Revise?}
  J -->|Yes| K[Create a new draft version]
  K --> I
  J -->|No| L[Approve exact storyboard version]
  L --> M[Create durable generation job]
  M --> N[Worker: prepare scenes]
  N --> O[Deepgram TTS]
  O --> P[Deepgram STT]
  P --> Q[Build timeline and captions]
  Q --> R[Remotion render]
  R --> S[Validate output]
  S --> T{Valid?}
  T -->|No| U[Fail safely; preserve prior output]
  T -->|Yes| V[Video ready for review]
  V --> W{Creator approves?}
  W -->|No| X[Request supported revision]
  X --> Y[Create replacement job/version]
  Y --> N
  W -->|Yes| Z[Approve video version]
  Z --> AA[Download MP4]
```

## 7. Frontend implementation

### 7.1 Dashboard

Required behavior:
- Show only the authenticated user's projects.
- Provide a clear **Create video** action.
- Show title, thumbnail when available, last-updated time and derived status.
- Basic filters: All, Drafts, Ready, Needs attention.
- Project actions: open, rename, download available export, delete with confirmation.
- Empty state with a sample topic and create action.
- Show autosave/operation status without claiming completion before the server confirms it.

No team switcher, analytics, billing or brand settings.

### 7.2 Idea screen

Fields and behavior:
- Topic: maximum 2,000 characters.
- Optional reference/teaching notes: maximum 20,000 characters.
- Optional audience context.
- Optional brainstorm action.
- Voice preset selector: curated Indian English Male / Female, with preview samples.
- Last-used voice preselected.
- Create storyboard action.

Client validation improves usability; the API must repeat all authoritative validation.

### 7.3 Storyboard screen

Show script and storyboard together:
- Scene number and learning purpose
- Narration text
- Visual description and supported scene type
- Representative schematic/preview where available
- Estimated duration
- Content or visual limitations
- Total estimated duration
- Revision conversation
- Autosave state
- Approve & generate action

Expected storyboard size is approximately six to ten scenes, adjusted to the topic. An approved version is immutable.

### 7.4 Generation and preview screen

Show the five actual stages:
1. Preparing scenes
2. Creating narration
3. Timing visuals and captions
4. Rendering video
5. Checking output

Do not display fabricated percentage progress. Show a stage indicator unless the worker exposes meaningful measurable progress.

When ready, show video player, captions, actual duration, download, revision action and Approve video.

### 7.5 Browser interruption

Closing the browser must not cancel a submitted operation. On return:
- Fetch current project and version state.
- Fetch active operations and generation jobs.
- Resume polling or refresh based on durable IDs.
- Never infer success from stale client state.
- Never blindly resubmit a request because the original response was lost.

## 8. Backend request and worker flow

### 8.1 Create project

1. Authenticate request using Better Auth session.
2. Resolve owner ID from the session, never from a client-supplied owner field.
3. Validate title and allowed project metadata.
4. Insert project with owner ID and timestamps.
5. Return project representation.

### 8.2 Brainstorm

1. Validate project ownership and input limits.
2. Create an operation and persist the prompt/context.
3. Return `202 Accepted` with operation ID.
4. Worker calls Gemini through the adapter.
5. Validate structured result and persist conversation messages/result.
6. Mark operation succeeded or failed.
7. Frontend polls operation state and renders result.

Brainstorming is optional and does not itself approve a storyboard or create a generation job.

### 8.3 Create storyboard

1. Validate topic, notes, voice preset and project ownership.
2. Persist operation before external provider work.
3. Worker sends constrained prompt to Gemini.
4. Parse structured output; reject malformed or unsupported scene patterns.
5. Validate narration, scene count, estimated duration and required fields.
6. Persist a new `DRAFT` storyboard version with parent/version metadata.
7. Mark operation successful and return the new version ID through operation result.

### 8.4 Revise storyboard

1. Revision command identifies target version and expected version/revision.
2. Confirm owner, version and editable status.
3. Ask Gemini for a revised candidate and change summary.
4. Validate complete candidate storyboard.
5. Save a new draft version; do not overwrite prior content.
6. Return candidate for creator review.
7. Require explicit approval before generation.

Stale updates should return a conflict response rather than silently overwriting newer work.

### 8.5 Approve storyboard and queue generation

1. Validate the requested storyboard version belongs to the user's project.
2. Confirm it is a reviewable draft and matches the expected version.
3. Atomically approve the exact version.
4. Atomically enforce one active generation pipeline per project.
5. Create generation job and operation records with immutable storyboard version reference.
6. Persist before dispatch.
7. Return `202 Accepted` and job/operation identifiers.

Use idempotency keys for commands that create durable work.

### 8.6 Worker pipeline

| Stage | Input | Work | Persisted output/checkpoint |
|---|---|---|---|
| Prepare scenes | Approved storyboard version | Convert supported scene structures to renderer-ready scene data | Validated scene manifest |
| Create narration | Approved narration text + selected preset | Deepgram TTS | Audio asset + provider metadata |
| Timing/captions | Generated audio | Deepgram STT; compare transcript with approved narration; derive word timings | Alignment/timing artifact and caption data |
| Build timeline | Scenes + narration + timings | Assign scene durations, transitions and animation cues | Timeline manifest |
| Render | Validated scene/timeline/audio assets | Remotion render | Preview/final MP4 asset |
| Validate output | Rendered file | Check dimensions, ratio, codec/container, duration, file readability and caption presence | Validation report and video version |

Provider calls and rendering must run outside ordinary HTTP request handlers.

### 8.7 Transcript alignment

STT output may differ from approved narration, especially for technical terms, names, acronyms and numbers. The implementation must:
- Compare recognized text with the approved script.
- Flag material mismatches for correction rather than silently changing approved narration.
- Preserve word-level start/end timing.
- Ensure caption segmentation is readable and synchronized.
- Keep the approved narration as the source of truth for spoken content.

### 8.8 Video validation

At minimum validate:
- MP4 container and supported video encoding
- 1080 × 1920 dimensions and 9:16 aspect ratio
- Initially 30 fps
- Duration between 60 and 90 seconds
- File is readable/playable
- Audio exists and is synchronized
- Captions are present and legible
- Scene sequence and ending are present
- No missing required assets

A technically valid file is not automatically creator-approved. It first becomes `READY_FOR_REVIEW`.

## 9. Data model mapping

Use the MongoDB Database Design as the canonical collection/schema specification. Phase 1 primarily uses:

| Collection | Phase 1 responsibility |
|---|---|
| Better Auth user/session records | Authentication and session ownership |
| `projects` | Private project metadata and current pointers |
| `conversations` | Conversation container and context |
| `conversationMessages` | User prompts, Gemini responses and revisions |
| `operations` | Brainstorm/storyboard operation lifecycle |
| `storyboardVersions` | Immutable draft/approved storyboard versions |
| `generationJobs` | Generation lifecycle, stages, retries, leases |
| `assets` | Audio, timing, preview, final video and thumbnail metadata |
| `videoVersions` | Generated output version, validation and approval |
| `idempotencyRecords` | Duplicate command protection |
| `operationEvents` | Auditable state/stage events |

All user-owned documents include owner scope. Every nested reference must be checked against the same owner and project. Do not store binary media in MongoDB documents.

## 10. API integration

Use the API Design Specification v1.0 as the route/contract baseline. Phase 1 route groups:

- Auth/session: Better Auth-managed endpoints
- `/api/v1/me` and user preferences
- `/api/v1/projects`
- `/api/v1/projects/:projectId/conversations`
- `/api/v1/projects/:projectId/brainstorms`
- `/api/v1/projects/:projectId/storyboards`
- `/api/v1/projects/:projectId/storyboard-versions/:versionId/approve`
- `/api/v1/projects/:projectId/generation-jobs`
- `/api/v1/operations/:operationId`
- `/api/v1/generation-jobs/:jobId`
- `/api/v1/projects/:projectId/video-versions`
- `/api/v1/video-versions/:videoVersionId/approve`
- `/api/v1/assets/:assetId/download` or the approved equivalent

The exact route names and request/response envelopes must match the existing API specification and OpenAPI file. Do not create a second competing contract. Instagram routes are not part of Phase 1 implementation.

### Async API behavior

- Return `202 Accepted` when work is queued.
- Include operation/job ID and a status URL.
- Polling returns durable server state.
- Use consistent error envelopes.
- Use idempotency keys on commands that create work.
- Use optimistic concurrency/version checks for approvals and revisions.

## 11. Asset storage and access

- MongoDB stores metadata and object references only.
- Store binary audio, alignment artifacts, timeline manifests, preview MP4, final MP4 and thumbnails in private object storage.
- Object keys must be owner/project/version scoped and non-guessable.
- Do not make buckets public.
- Issue short-lived authorized download/preview access after checking session ownership.
- Validate upload/render outputs before marking assets ready.
- Keep artifact provenance: source version, generation job, stage, content type, size and checksum where practical.
- Define temporary artifact cleanup during implementation; no full retention engine is in scope.

Exact AWS object-storage service and access pattern must be confirmed against deployment constraints.

## 12. Security and privacy

- Internal approved-email allowlist is enforced server-side.
- Identity comes from Better Auth session.
- Every project, operation, version, job and asset lookup is owner-scoped.
- Validate nested references to prevent cross-project/cross-user access.
- Keep Gemini/Deepgram secrets in server-side environment/secret configuration.
- Never return provider API keys or raw tokens to React.
- Avoid logging full prompts, private notes, authorization headers or secrets.
- Rate-limit expensive generation/brainstorm commands at an operationally appropriate level.
- Temporary media URLs must expire.
- Clear private client cache on sign-out.

## 13. Reliability, retry and recovery

- Persist operation/job state before dispatching work.
- Use atomic worker claims and lease/heartbeat strategy; exact durations are benchmark/config decisions.
- Use bounded retries with backoff for transient provider/network errors.
- Do not retry malformed input or permanent validation failures without correction.
- Persist stage checkpoints and artifact references after successful stages.
- Resume from a safe checkpoint only when prior artifacts are validated and compatible.
- A failed new generation must not replace/delete the last successful video.
- Browser closure does not cancel background work.
- Duplicate submissions with the same idempotency key must not create duplicate jobs.
- Cancellation is cooperative and best-effort once external work begins.
- Record safe error category, retryability and correlation identifiers.

Exact retry counts, backoff, lease duration, worker concurrency and queue technology remain to be selected after measurement.

## 14. Observability

Capture:
- User/project/version IDs (internal identifiers only)
- Operation ID, generation job ID and correlation ID
- Stage transitions and stage duration
- Provider and renderer failure category
- Retry count and final outcome
- Asset IDs, validation result and render duration

Do not log secrets, tokens or full authorization headers. Monitor provider errors, render failures, queue age, worker restarts, generation success and median/p95 duration.

## 15. Implementation work breakdown

### Workstream A — Foundation
- Initialize React and Node/Express applications.
- Configure environment validation and structured logging.
- Configure MongoDB connection and indexes.
- Integrate Better Auth.
- Add approved-email allowlist.
- Add owner-scoped authorization middleware.
- Configure local development and CI checks.

### Workstream B — Projects and dashboard
- Implement project CRUD.
- Implement dashboard queries and filters.
- Implement preferences and voice preset selection.
- Implement project workspace routing.
- Add autosave and conflict handling.

### Workstream C — Gemini planning
- Implement Gemini adapter.
- Define strict request/response schemas.
- Implement brainstorm operation.
- Implement storyboard creation and versioning.
- Implement revision and approval commands.
- Add prompt/provider error mapping.

### Workstream D — Durable jobs
- Implement operation and generation job persistence.
- Implement dispatch/worker claim.
- Implement stage state updates and checkpoints.
- Implement cancellation request and bounded retry behavior.
- Implement status polling and browser resume.

### Workstream E — Audio, timing and rendering
- Implement Deepgram TTS adapter and configured voice presets.
- Implement Deepgram STT adapter.
- Implement transcript/script comparison.
- Implement caption grouping and timeline builder.
- Implement Remotion composition and render worker.
- Implement output validation and asset metadata.

### Workstream F — Preview, approval and export
- Implement secure preview/download.
- Implement video version review and approval.
- Preserve previous successful output.
- Implement supported revision invalidation/reuse rules.
- Complete UI states and error recovery.

### Workstream G — Deployment and internal verification
- Benchmark render workload and provider latency.
- Select AWS compute, queue, networking and object-storage services.
- Deploy backend/worker/frontend.
- Configure GitHub Actions CI/CD.
- Run multi-user isolation, failure, restart and output-quality tests.

## 16. Suggested implementation order

1. Repository, environment and CI foundation.
2. Better Auth and approved-user access.
3. MongoDB models, indexes and validation.
4. Project CRUD and dashboard.
5. Idea input, preferences and conversation persistence.
6. Gemini brainstorm/storyboard and operation polling.
7. Storyboard revision, versioning and approval.
8. Durable generation job/worker framework.
9. Deepgram TTS and STT integration.
10. Timeline/caption builder.
11. Remotion render integration and output validation.
12. Video preview, revisions, approval and download.
13. AWS deployment benchmark and internal test cycle.

Do not build Instagram delivery in this phase.

## 17. Test strategy

### Unit tests
- Input/schema validation
- Storyboard response parser
- Scene-type validation
- Duration estimation
- Transcript/script comparison
- Caption grouping
- Timeline construction
- State transition guards
- Idempotency behavior

### Integration tests
- Better Auth session and approved-user gate
- Owner-scoped project CRUD
- Gemini adapter success/failure/malformed output
- Storyboard version creation and approval
- Job creation, worker claim and stage checkpoint
- Deepgram TTS/STT adapter behavior
- Remotion render and output validation
- Asset authorization and download
- Retry, cancellation and worker restart

### End-to-end tests
1. Sign in as approved user.
2. Create project and generate storyboard.
3. Revise storyboard and verify prior version remains unchanged.
4. Approve exact storyboard version.
5. Start generation and close browser.
6. Reopen project and confirm job progress/resume.
7. Complete render and preview.
8. Verify dimensions, ratio, duration, audio and captions.
9. Approve and download.
10. Force a failed second generation and verify previous successful video remains available.
11. Verify a second user cannot access first user's project, jobs or assets.

## 18. Phase 1 acceptance criteria

Phase 1 is complete only when:

- Approved users can sign in and access private workspaces.
- User A cannot read or mutate User B's projects, conversations, versions, jobs or assets.
- A creator can create a project and submit a topic/notes within defined limits.
- Brainstorming is optional and does not bypass storyboard review.
- Gemini output is schema-validated before persistence.
- Storyboard revisions create new versions; approved versions are immutable.
- Generation requires explicit approval of an exact storyboard version.
- Generation runs outside HTTP request handlers and survives browser closure.
- Stage/job state is durable and visible after reload.
- Deepgram TTS produces narration and STT produces word-level timing from generated audio.
- Caption/timeline artifacts are validated and aligned with approved narration.
- Remotion produces a playable vertical 1080 × 1920 MP4 at the configured frame rate.
- Export duration is within 60–90 seconds.
- The creator can preview, request supported revisions, approve and download.
- Failed generation does not destroy the last successful video.
- Duplicate requests do not create duplicate generation jobs.
- Provider secrets and private media are not exposed to the browser.
- Internal evaluation targets from PRD are measured: usable output, hands-on time, generation success, duration and latency.

## 19. Phase exit and handoff to Phase 2

**Phase 1 exit:** approved internal users can reliably create, revise, preview, approve and download an explainer video, with owner isolation and durable recovery.

**Phase 2 begins:** Meta developer setup, Instagram OAuth, per-user account connection, post-now flow, scheduling, cancellation/rescheduling, publish outcome reconciliation and authorization expiry handling.

Phase 2 must use the immutable approved video version produced by Phase 1. Phase 1 does not need Instagram credentials to support download.

## 20. Open implementation decisions

The following require validation rather than assumption:
- Exact AWS compute, queue, scheduler and object-storage services
- Worker deployment topology and concurrency
- Queue/lease/heartbeat durations and recovery policy
- Exact Gemini and Deepgram model/voice IDs and account availability
- Remotion resource sizing and measured render latency
- Provider timeout/retry budgets
- Polling cadence versus future event transport
- Temporary artifact cleanup and operational retention settings
- Final quality thresholds for caption readability and timing

Record verified decisions in implementation configuration or ADRs. Do not silently expand product scope.

---

**Document control:** Aivelo Phase 1 — Idea to Export, Implementation Design Specification, v1.0.  
**This document is a design and delivery plan, not evidence of a completed implementation.**
