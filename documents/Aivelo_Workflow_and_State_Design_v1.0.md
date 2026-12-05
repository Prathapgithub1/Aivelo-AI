# Aivelo — Workflow & State Design

**Document:** Workflow & State Design Specification  
**Version:** 1.0  
**Date:** 30 November 2026  
**Status:** Proposed implementation design aligned to Aivelo PRD v2.1, System Design v1.0, API Design v1.0, and MongoDB Database Design v1.0.

---

## 1. Purpose

This document defines the runtime workflows and state transitions for Aivelo V1. It explains how user actions become durable operations, how background work progresses, how versions remain immutable, and how the application recovers from failures or interrupted browser sessions.

It is an implementation design, not a claim that these workflows have already been implemented. State labels and transition guards below are proposed implementation contracts where the source documents leave implementation detail open.

## 2. Design principles

1. **Separate state dimensions.** Project editing, storyboard approval, generation, video approval, Instagram publishing, and scheduling are independent concerns.
2. **Persist before doing external work.** Create an operation/job/publish intent before dispatching background or provider work.
3. **Pin immutable inputs.** Every generation job references one exact approved storyboard version; every publish/schedule references one exact approved video version and destination.
4. **One active generation pipeline per project.** Prevent concurrent generation/revision pipelines from racing over the same project in V1.
5. **Browser-independent execution.** Closing the browser does not cancel submitted work. The UI reloads server state on return.
6. **Retry only when safe.** Retry transient failures with bounded attempts. Do not blindly retry Meta publishing when the outcome is uncertain.
7. **Preserve the last good output.** A failed new render must not replace or delete the latest successful video.
8. **Owner-scope every operation.** Resolve the owner from the authenticated session and enforce ownership on every resource and nested reference.
9. **Never silently change approved content.** Material narration/story changes require a new storyboard version and approval.
10. **Use explicit user confirmation for irreversible actions.** Video approval, immediate publishing, and schedule confirmation are deliberate actions.

## 3. Actors and system responsibilities

| Actor/component | Responsibility |
|---|---|
| Creator (internal approved user) | Supplies topic/notes, reviews and approves storyboard/video, chooses export or publishing action |
| React application | Presents workflow, submits commands, polls/reconciles durable state, prevents duplicate clicks while requests are pending |
| Node.js/Express API | Authenticates, authorizes, validates commands, creates durable records, exposes state and results |
| Gemini adapter | Brainstorming, narration/storyboard creation, revision interpretation |
| Background worker | Executes durable operations and generation stages outside the HTTP request lifecycle |
| Deepgram TTS/STT adapters | Generate narration audio and derive word-level timing from the generated audio |
| Timeline builder | Produces measured scene/caption/animation timing artifacts |
| Remotion renderer | Renders preview/final MP4 from validated structured scene/timeline data |
| Meta adapter | OAuth connection and Instagram media publishing |
| MongoDB | Stores workflow state, versions, references, leases, event summaries and idempotency records |
| Private object storage | Stores binary audio, alignment/timing artifacts, previews, final videos and thumbnails |

## 4. End-to-end workflow overview

```mermaid
flowchart TD
  A[Sign in] --> B[Create or open project]
  B --> C{Need brainstorming?}
  C -->|Yes| D[Brainstorm topics]
  C -->|No| E[Enter topic and notes]
  D --> E
  E --> F[Create storyboard operation]
  F --> G[Review combined script and storyboard]
  G --> H{Revise?}
  H -->|Yes| I[Create new draft storyboard version]
  I --> G
  H -->|No| J[Approve exact storyboard version]
  J --> K[Queue generation job]
  K --> L[TTS narration]
  L --> M[STT word timing]
  M --> N[Build timeline and captions]
  N --> O[Render with Remotion]
  O --> P[Validate output]
  P --> Q{Valid?}
  Q -->|No| R[Fail job; preserve previous video]
  Q -->|Yes| S[Ready for video review]
  S --> T{Creator approves?}
  T -->|No| U[Request revision / keep reviewing]
  U --> V[Classify change]
  V -->|Narration or story change| I
  V -->|Visual or caption-display only| K
  T -->|Yes| W[Approved video version]
  W --> X{Next action}
  X -->|Download| Y[Download approved video]
  X -->|Post now| Z[Create publish intent]
  X -->|Schedule| AA[Create schedule]
  Z --> AB[Meta publish and reconcile]
  AA --> AC[Scheduler claim and publish]
```

## 5. Detailed user workflows

### 5.1 First video from a topic

1. Creator signs in and creates/opens a personal project.
2. Creator enters a topic, optional audience context and reference notes; selects a verified Indian English voice preset.
3. Creator may brainstorm first or proceed directly.
4. API creates a durable storyboard operation and returns `202 Accepted` with an operation identifier.
5. Worker asks Gemini for structured narration and scene plan, validates the response, and saves a new draft storyboard version.
6. UI displays the combined script and storyboard for review.
7. Creator revises or approves the exact displayed version.
8. Approval is a version-specific command. The approved version becomes immutable.
9. API creates a generation job pinned to that storyboard version and returns `202 Accepted`.
10. Worker executes the generation stages and persists progress/stage changes.
11. On successful output validation, a new video version becomes `READY_FOR_REVIEW`.
12. Creator previews captions and video, then approves the video version.
13. Creator downloads, posts now, or schedules that approved version.

### 5.2 Brainstorming

- Brainstorming is optional and does not create a generation job.
- Store the request/result in the project conversation and durable operation record.
- Return a short list, normally three to five ideas, each with an angle and takeaway.
- Selecting an idea populates the planning input; it does not bypass storyboard review or approval.
- A failed brainstorm can be retried without changing an existing approved storyboard or video.

### 5.3 Storyboard revision

1. Revision request targets the latest draft or an explicitly selected version.
2. Server checks ownership and that the target is a revisable draft/base version.
3. Gemini interprets the request against the target version and returns a complete candidate revision plus changed-scene information.
4. Validate schema, stable scene IDs, supported visual patterns, narration limits and duration estimate.
5. Save as a **new** draft version with a parent-version reference; never overwrite the previous version.
6. UI presents the new version and change summary. Creator may keep/revise/restore by selecting a prior version as the basis for a new draft.
7. Only explicit approval makes the selected version immutable and eligible for generation.

### 5.4 Video revision

Classify every request before deciding what to invalidate:

| Change category | Required action | Reuse policy | Approval requirement |
|---|---|---|---|
| Visual layout/style within supported patterns | Rebuild affected visuals and render | Reuse valid narration and alignment | No new storyboard approval if spoken content and meaning are unchanged; final video approval required |
| Caption spelling/display only | Rebuild caption artifact/render | Reuse audio and alignment when valid | Final video approval required |
| Narrator preset | Rebuild TTS, STT alignment, caption timing, timeline and render | Reuse approved narration text and compatible scene plan | No new storyboard approval unless spoken content changes; final video approval required |
| Spoken words/pronunciation | Rebuild affected audio, alignment, captions, timeline and render | Reuse only demonstrably compatible scene assets | If narration text/meaning changes, new storyboard version and approval |
| Scene order | Rebuild global timeline/transitions/render | Reuse valid individual scene assets | New storyboard approval if substantive ordering/meaning changes; otherwise final video approval |
| Major explanation rewrite | Create new storyboard draft | Reuse only demonstrably compatible assets | Storyboard approval and final video approval |
| Instagram caption/schedule | Update publishing payload before submission, or create a new intent/version as defined by API | Video unchanged | Explicit publish/schedule confirmation |

The previous successful video remains available while a replacement is built. Existing schedules continue to reference their originally approved video unless the creator explicitly replaces/reschedules through a supported flow.

### 5.5 Download

- Download is available only for a validated video; the product flow encourages final video approval before downstream use.
- Download does not require an Instagram connection.
- Use a short-lived authorized media URL or authenticated download endpoint; do not expose permanent object-storage credentials/keys.

### 5.6 Instagram connection and publishing

1. Creator selects Post now or Schedule.
2. If not connected, start Meta OAuth using a one-time state value bound to the user/session; return to the same project after callback.
3. Verify account eligibility, permissions and connection status before enabling submission.
4. Show connected account identity, exact approved video version and caption.
5. Creator explicitly confirms the action.
6. Persist immutable publish intent/schedule payload before dispatching to Meta.
7. Worker submits media and records provider identifiers/results.
8. UI displays confirmed success or an actionable failure. Unknown provider outcomes require reconciliation, not a blind retry.

### 5.7 Scheduling

- Store the scheduled instant in UTC and retain the original IANA timezone (for example `Asia/Kolkata`).
- Schedule pins the exact approved video version, Instagram connection/destination, caption and media asset/content hash.
- Project edits and later video versions do not mutate a saved schedule.
- Reschedule/cancel is allowed only while status is `SCHEDULED` and before a worker claims it.
- Claim and cancellation compete through one atomic conditional update; exactly one can win.
- If Meta authorization expires, pause the schedule and ask the creator to reconnect. Do not silently publish after a missed window; late-delivery behavior must be explicit and confirmed.

### 5.8 Resume after browser interruption

- Submitted operations/jobs continue on the server.
- On page load, fetch project, latest versions, active operations/jobs, schedules and publish intents from the API.
- UI must not infer success from a previous optimistic state or resubmit a command just because a request response was lost.
- Use returned operation/job/intent IDs and idempotency keys to reconcile.
- If an action's outcome is unknown, show a pending/reconciliation state and poll/refresh durable server state.
- Clear private cached project/Instagram data on sign-out and scope any cache by owner ID.

## 6. State model catalogue

### 6.1 Project state

Project is a container, not a single workflow state machine. Avoid a global lifecycle enum such as `GENERATING` or `PUBLISHED` as the source of truth. Keep pointers and metadata such as:

- `activeDraftStoryboardVersionId`
- `latestSuccessfulVideoVersionId`
- `activeGenerationJobId` (nullable concurrency gate)
- `archivedAt` / deletion marker

Dashboard labels are derived from child records. An optional display summary may be cached, but must be recomputable and must not override child state.

### 6.2 Storyboard version states

| State | Meaning | Allowed next state(s) |
|---|---|---|
| `DRAFT` | Editable candidate version | `APPROVED`, `SUPERSEDED`, `FAILED` |
| `APPROVED` | Creator approved this exact immutable version | No content mutation; a later version may be created |
| `SUPERSEDED` | Replaced as the current working candidate by a newer version | Terminal for that version |
| `FAILED` | Candidate creation/validation failed | Terminal; retry creates a new operation/candidate |

`PLANNING` and `REVIEW_READY` may be represented as operation states/UI phases rather than persisted storyboard-version states. This avoids mixing work-in-progress operation status with the durable version lifecycle.

### 6.3 Operation states (brainstorm/storyboard create/revision)

`QUEUED → RUNNING → SUCCEEDED | FAILED | CANCELLED`

- `SUCCEEDED`: result reference persisted (for example storyboard version ID or brainstorm result).
- `FAILED`: error category and safe user message persisted; retryable flag indicates whether a new attempt is reasonable.
- `CANCELLED`: only if cancellation is supported and worker has not committed a result; otherwise report current state/conflict.

### 6.4 Generation job states and stages

**Job state:**

`QUEUED → RUNNING → SUCCEEDED | FAILED | CANCELLED`

`RUNNING → CANCEL_REQUESTED → CANCELLED` (cooperative cancellation path)

**Stages while running:**

1. `PREPARING_SCENES`
2. `CREATING_NARRATION`
3. `TIMING_CAPTIONS`
4. `RENDERING_VIDEO`
5. `VALIDATING_OUTPUT`

A job state describes lifecycle; stage describes current work. Do not combine them into a large set of states such as `RUNNING_TTS`, `RUNNING_RENDER`, etc.

| Transition | Guard/action |
|---|---|
| Create → `QUEUED` | Approved storyboard version exists; owner authorized; no active project generation pipeline; idempotency key accepted |
| `QUEUED` → `RUNNING` | Worker atomically claims job and records lease/claim metadata |
| Stage A → Stage B | Current stage completed and its output artifact reference is persisted and validated |
| `RUNNING` → `SUCCEEDED` | All stages complete; output passes duration, dimensions, encoding, caption and media checks; video version saved |
| `RUNNING` → `FAILED` | Non-retryable failure or retry budget exhausted; safe error stored |
| `RUNNING` → retry | Transient failure; bounded attempts/backoff; job remains traceable and stage resumes only from a safe checkpoint |
| `RUNNING` → `CANCEL_REQUESTED` | Creator requests cancellation; worker checks between stages and before expensive/irreversible work |
| `CANCEL_REQUESTED` → `CANCELLED` | Worker stops safely and records completed artifacts for lifecycle cleanup/reuse |

Cancellation is best-effort once an external provider/render stage has started. A cancelled/failed job must not remove the last successful video. A cancelled render must not produce an approved video.

### 6.5 Video version states

`BUILDING → VALIDATING → READY_FOR_REVIEW → APPROVED`

Failure paths: `BUILDING | VALIDATING → FAILED`.

- `READY_FOR_REVIEW` means output is technically valid and awaits creator review; it is not publishable yet.
- `APPROVED` means creator explicitly approved this exact video artifact.
- Approved video records/artifacts are immutable. A later revision creates a new video version.
- Preserve previous approved video if a later version fails or is rejected.

### 6.6 Instagram connection states

Connection state model:

- `CONNECTED`
- `REAUTHORIZATION_REQUIRED`
- `DISCONNECTED`

Transitions: OAuth success → `CONNECTED`; expired/revoked token or missing permission → `REAUTHORIZATION_REQUIRED`; explicit disconnect/revocation → `DISCONNECTED`.

Do not expose access tokens to the client or logs. Connection ownership must match the publishing user's owner ID.

### 6.7 Publish intent states

`QUEUED → PUBLISHING → PUBLISHED | FAILED | OUTCOME_UNKNOWN`

- `QUEUED`: immutable payload persisted and ready for worker.
- `PUBLISHING`: worker owns a valid claim and has begun provider submission.
- `PUBLISHED`: Meta outcome confirmed; persist media ID/permalink and confirmation time.
- `FAILED`: definite failure where provider did not publish (or provider explicitly rejected); store actionable category.
- `OUTCOME_UNKNOWN`: request may have reached Meta but confirmation is unavailable (for example timeout/network interruption). Reconcile before retry.

A retry after a definite failure is a controlled new attempt with idempotency protection. A deliberate second post is a new publish intent, not a retry of the original intent.

### 6.8 Schedule states

`SCHEDULED → CLAIMED → PUBLISHING → PUBLISHED | FAILED | OUTCOME_UNKNOWN`

Other paths:
- `SCHEDULED → CANCELLED` only if cancellation wins atomically before claim.
- `SCHEDULED → PAUSED` if authorization needs attention or a required precondition is no longer met.
- `PAUSED → SCHEDULED` after the user resolves the issue and confirms the schedule remains valid.

Once `CLAIMED`, cancellation/rescheduling is no longer guaranteed. Return current state and explain that publishing may already be in progress.

## 7. Transition and concurrency rules

### 7.1 Command handling pattern

For each mutating API command:

1. Authenticate request.
2. Resolve owner from session; ignore any client-supplied owner ID.
3. Load resource using owner-scoped query.
4. Validate current state and expected version/ETag where relevant.
5. Validate request schema and cross-resource ownership.
6. Apply an atomic conditional transition or transaction.
7. Persist operation/job/intent and idempotency record before dispatch.
8. Dispatch background work through the selected queue/worker mechanism (implementation choice remains open).
9. Return resource IDs and current state (`202` for accepted async work).

### 7.2 Idempotency

- Require or strongly recommend an idempotency key for commands that create asynchronous operations, generation jobs, publish intents and schedules.
- Scope keys to owner and operation type/resource.
- Same key + same canonical request payload returns the original result/resource.
- Same key + different payload returns `409 IDEMPOTENCY_KEY_REUSED`.
- A retry with a new key is not automatically safe for external publishing; reconcile the original intent first.

### 7.3 Concurrency guards

- Enforce one active generation/revision pipeline per project with an atomic claim/unique active-job guard, not read-then-write logic.
- Use optimistic version checks for storyboard edits/approval so stale tabs cannot approve an outdated draft accidentally.
- Use atomic schedule claim/cancel compare-and-set.
- Worker claims should have lease/claim IDs and expiry/recovery behavior so crashed workers do not permanently strand work.
- Only the worker holding the current claim may advance a job or publish intent.

### 7.4 Transactions and partial failure

Use MongoDB transactions when available for related database writes that must commit together (for example create job + claim project). External Gemini, Deepgram, Remotion and Meta calls cannot be included in a MongoDB transaction. Use durable records, stage checkpoints, idempotency and reconciliation to manage the boundary. Exact queue/outbox implementation remains an infrastructure decision; do not assume a particular AWS queue service in this design.

## 8. Failure handling and recovery matrix

| Failure | Persisted state | User experience | Recovery |
|---|---|---|---|
| Gemini timeout during brainstorm/storyboard | Operation `FAILED`, retryable | Show retry action and safe explanation | Retry operation with bounded backoff |
| Gemini output invalid/unsupported | Operation `FAILED` or candidate `FAILED` | Explain content could not be prepared | Correct input/revise; do not feed unvalidated output to renderer |
| Deepgram TTS transient failure | Job remains retryable/ultimately `FAILED` | Show generation issue; preserve prior video | Bounded retry from safe stage |
| STT timing mismatch or missing words | Job fails validation or enters controlled correction path | Do not fabricate timestamps; show retry/review message | Re-run STT or tested fallback; verify transcript against approved script |
| Timeline/scene validation failure | Job `FAILED` | Show actionable generation error | Fix structured input; create new attempt/job as appropriate |
| Remotion render failure | Job `FAILED` | Keep prior successful video visible | Retry render if transient; reuse valid prior artifacts |
| Output duration/resolution/encoding invalid | Job `FAILED`; candidate video not approved | Do not offer publish | Rebuild/validate again |
| Browser closes during work | Server state unchanged | No user-facing failure | Reload and reconcile from API |
| Worker crashes/lease expires | Job remains recoverable | Show queued/running based on persisted claim | Reclaim safely after lease expiry; guard against duplicate stage execution |
| Instagram token expired before submission | Connection `REAUTHORIZATION_REQUIRED`; intent/schedule not sent | Ask creator to reconnect | Resume only after eligibility check and user confirmation where needed |
| Meta definite rejection | Publish intent `FAILED` | Show reason and corrective action | Fix permission/media/caption then submit controlled new attempt |
| Meta timeout after possible submission | Publish intent `OUTCOME_UNKNOWN` | Show “checking publishing status”; disable blind retry | Reconcile with Meta/provider evidence; mark published or safe-to-retry |
| Schedule cancellation races with worker | Exactly one atomic transition wins | Show cancelled or already claimed | If claimed, explain cancellation is no longer guaranteed |

## 9. State persistence and event history

Use the existing MongoDB collection design:

- `operations`: brainstorm and storyboard creation/revision lifecycle.
- `storyboardVersions`: immutable version content and approval/supersession metadata.
- `generationJobs`: job state, current stage, attempts, checkpoints and result video reference.
- `videoVersions`: output lifecycle, validation and creator approval.
- `instagramConnections`: account connection status and encrypted server-side authorization data.
- `publishIntents`: immediate publish payload and external outcome.
- `schedules`: scheduled payload, claim and publishing outcome.
- `idempotencyRecords`: deduplicate repeated client commands.
- `operationEvents`: bounded, non-sensitive diagnostic/event history.
- `assets`: metadata and references to private object-storage binaries.

Do not put large audio/video binaries or unbounded provider responses in MongoDB. Do not duplicate Better Auth session/password data in application workflow records.

### Event examples

- `storyboard.operation.queued`
- `storyboard.version.created`
- `storyboard.version.approved`
- `generation.job.queued`
- `generation.stage.started`
- `generation.stage.completed`
- `generation.job.failed`
- `video.version.ready_for_review`
- `video.version.approved`
- `publish.intent.queued`
- `publish.outcome_unknown`
- `publish.confirmed`
- `schedule.claimed`
- `schedule.cancelled`

Events are for audit/diagnostics and must not contain access tokens, raw authorization headers, secret provider payloads or private object-storage credentials.

## 10. API and frontend behavior mapping

| User action | API capability (from API Design v1.0) | Expected response/behavior |
|---|---|---|
| Brainstorm | `POST /projects/{projectId}/brainstorms` | `202`; operation ID; poll operation |
| Create storyboard | `POST /projects/{projectId}/storyboards` | `202`; operation ID; show review when result is ready |
| Revise storyboard | Storyboard revision endpoint | `202`; new draft version; prior version retained |
| Approve storyboard | Storyboard approval endpoint | Conditional transition; stale version returns `409` |
| Start generation | Generation endpoint | `202`; job ID; display stage/progress |
| Read job status | Generation job read endpoint | Return job state, stage, safe error and result reference |
| Approve video | Video approval endpoint | Only `READY_FOR_REVIEW` version can be approved |
| Connect Instagram | OAuth start/callback endpoints | Bind state to owner; return connection status |
| Post now | Immediate publish endpoint | Persist intent and return `202`; reconcile provider result |
| Schedule | Schedule create endpoint | Persist immutable payload and return schedule ID |
| Cancel/reschedule | Schedule mutation endpoints | Only succeeds from `SCHEDULED` via atomic transition |
| Resume project | Project + operations/jobs/videos/publishing reads | Rebuild UI from durable server state |

The API names above refer to the existing API design. Exact request fields and endpoint paths must remain synchronized with its OpenAPI specification during implementation.

## 11. Authorization and security invariants

- All project, storyboard, operation, job, asset, video, connection, publish-intent and schedule reads/writes are owner-scoped.
- A resource ID is not authorization. Every nested reference must be checked against the same owner/project.
- Internal worker callbacks require authenticated service-to-service credentials and must validate job/claim identity.
- Meta credentials remain encrypted server-side; never send tokens to React or write them to logs/events.
- OAuth state is short-lived, single-use and bound to the initiating owner/session.
- Media URLs are short-lived and private; ensure Meta ingestion can access the media for the required window without making the bucket public.
- Sign-out clears private client caches but does not cancel submitted server-side work.

## 12. Derived dashboard status

The dashboard should summarize, not replace, the underlying state dimensions. Suggested priority rules:

1. If a publish intent is `OUTCOME_UNKNOWN`, show **Checking Instagram status**.
2. Else if a publish intent is `PUBLISHING` or a schedule is `CLAIMED`/`PUBLISHING`, show **Publishing**.
3. Else if a schedule is `SCHEDULED`, show **Scheduled**.
4. Else if a generation job is `QUEUED`/`RUNNING`, show **Generating video** with stage.
5. Else if latest video is `READY_FOR_REVIEW`, show **Video ready for review**.
6. Else if active storyboard is `DRAFT`, show **Storyboard ready to review** or **Continue editing**.
7. Else if an approved video exists, show **Ready to publish / Download**.
8. Otherwise show **Draft / Start creating**.

This is a display-only priority proposal. It must never be used as the source of truth for API authorization or transitions.

## 13. Acceptance criteria

### Workflow
- Creator can brainstorm or skip brainstorming.
- Storyboard is reviewed and approved before generation.
- Revisions create new storyboard versions; approved versions remain unchanged.
- Generation runs without an open browser tab.
- UI can resume from persisted state after reload/sign-out/sign-in.
- Video must pass validation and explicit creator approval before publishing.
- Download does not require Instagram connection.
- Post now and scheduling require explicit confirmation and a connected eligible destination.

### State and reliability
- Project state is not used to collapse independent workflow states.
- Every generation job pins one approved storyboard version.
- One active generation pipeline per project is enforced atomically.
- Duplicate requests with the same idempotency key do not create duplicate work.
- Previous successful video remains available when a new generation fails.
- Schedule claim and cancellation cannot both succeed.
- Unknown Meta outcome is reconciled before retry; duplicate posts are not created by blind retry.
- Stale approval/revision requests return conflict rather than silently overwriting newer versions.
- All state transitions are owner-authorized and validated.

## 14. Open implementation decisions

The following are intentionally not fixed by the source documents and must be validated during implementation:

- Exact background queue, scheduler and worker deployment topology.
- Exact lease duration, heartbeat interval and worker recovery policy.
- Whether operation cancellation is exposed for every operation type or only generation.
- Exact retry counts/backoff per provider and stage.
- Exact late-schedule policy after missed execution time.
- Exact Meta reconciliation mechanism and evidence available for uncertain publishes.
- Exact API polling interval or event transport (polling is sufficient as an initial approach; no realtime transport is mandated here).
- Whether storyboard planning/review intermediate phases are persisted as separate states or represented through operation state and UI derivation.
- Exact retention period for event records, temporary artifacts and idempotency records.

Do not resolve these by silently selecting unapproved infrastructure services or provider behavior. Record decisions in the implementation ADR/configuration when verified.

## 15. Source alignment

This design is based on the existing Aivelo PRD v2.1 (especially user flows, pipeline, revision invalidation, state/versioning and consistency rules), System Design v1.0 (background jobs, generation stages, publishing and failure handling), API Design v1.0 (async operations and state models), and MongoDB Database Design v1.0 (operations, generation jobs, publish intents, schedules, idempotency, event records and atomic concurrency patterns).

Where the source documents use slightly different labels—for example `CANCEL REQUESTED` in the System Design versus `CANCELLED` in API/database examples—this document standardizes the lifecycle as `CANCEL_REQUESTED` (transitional request flag/state) followed by terminal `CANCELLED`. Keep the stored schema and OpenAPI enums synchronized before implementation.
