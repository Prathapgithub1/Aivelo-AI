
# Aivelo API Design Specification v1.0
**Date:** November 30, 2026  
**Status:** Proposed API contract for product-owner review  
**Source baseline:** Aivelo PRD v2.1 (November 27, 2026) and System Design v1.0 (November 29, 2026)  
**Base path:** `/api/v1` | **Style:** REST/HTTPS/JSON | **OpenAPI:** 3.1

> Important: The PRD defines required API capabilities but leaves exact route names and detailed schemas open. Route names, JSON field names, envelopes, enums and several HTTP conventions below are proposed implementation decisions for review—not already-approved PRD facts.

## 1. Purpose and scope
This document defines the API contract for Aivelo internal V1 before UI implementation and database design. It covers Better Auth integration boundaries, personal preferences, projects, ideas, storyboards, voice presets, durable generation jobs, videos/assets, Instagram connection, publishing, scheduling, and internal worker callbacks.

Out of scope: public registration, organizations/team collaboration, shared workspaces, billing/credits, analytics dashboard, brand editor, other social platforms, Stories/carousels, bulk generation, arbitrary web research, uploads of PDFs/videos, full timeline editor, AI avatars, voice cloning, multilingual output, and final AWS topology.

## 2. Product/API principles
1. Support the four-step flow: Idea → Review storyboard → Generate/review video → Publish.
2. Require storyboard approval before generation and final video approval before publishing.
3. Derive owner identity from the authenticated session. Never trust client-supplied `ownerId`.
4. Return durable job/operation IDs for long-running work.
5. Browser closure, refresh, or sign-out does not cancel submitted server-side work.
6. Deduplicate repeated side-effecting requests.
7. Approved storyboard versions and approved/published video versions are immutable.
8. A schedule pins one exact video version, destination, caption, time and timezone.
9. MongoDB stores application state/metadata; private AWS object storage stores media binaries.
10. Provider credentials remain server-side; media access requires authorization.
11. Use a modular Node.js/Express backend, not premature microservices.
12. Report stage progress; never invent percentages.

## 3. API conventions
- Environment-specific base URL: `https://{api-host}/api/v1`
- HTTPS only; `Content-Type` and `Accept`: `application/json`.
- Opaque string resource IDs; JSON uses camelCase.
- Timestamps use ISO 8601 UTC. Schedules also retain an IANA timezone such as `Asia/Kolkata`.
- Better Auth owns sign-in, sign-out, session creation and session-cookie handling. Its exact routes/cookie names must be documented from the installed version; do not invent duplicate auth endpoints here.
- Proposed success envelope:
```json
{
  "data": {},
  "meta": { "requestId": "req_123" }
}
```
- Proposed list envelope:
```json
{
  "data": [],
  "meta": {
    "requestId": "req_123",
    "pagination": { "limit": 20, "nextCursor": null, "hasMore": false }
  }
}
```
- Proposed error envelope:
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "The request could not be processed.",
    "details": [{ "field": "topic", "issue": "Required" }],
    "requestId": "req_123"
  }
}
```
- Cursor pagination proposal: default 20, maximum 100.
- Require `Idempotency-Key` on storyboard creation, generation start, publish intent, schedule creation and other externally side-effecting operations.
- Reusing a key with the same payload returns the original operation/result; using it with a different payload returns `409 IDEMPOTENCY_KEY_REUSED`.

## 4. Authentication and authorization
- Protected routes require a valid Better Auth session.
- Internal release access is restricted to approved email addresses. No public signup/onboarding API.
- Resolve owner from the session on the server.
- Scope every project, storyboard, revision, job, asset, video, Instagram connection, publish intent and schedule to that owner.
- Check ownership through the parent project for nested resources.
- Return `404 RESOURCE_NOT_FOUND` for inaccessible IDs to avoid disclosing another user's data.
- Worker callbacks use service-to-service authentication, not creator sessions.
- Instagram OAuth state is short-lived, single-use and bound to the initiating user/session.
- Sign-out does not cancel jobs.

## 5. Proposed endpoint inventory

### System
| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/health` | Liveness/readiness; detailed diagnostics internal only |

### Current user and preferences
| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/me` | Current authenticated user and preferences |
| PATCH | `/me/preferences` | Default voice preset and timezone |

### Projects
| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/projects` | Owner-scoped, cursor-paginated list; optional status filter |
| POST | `/projects` | Create project |
| GET | `/projects/{projectId}` | Read project |
| PATCH | `/projects/{projectId}` | Rename/update permitted draft metadata |
| DELETE | `/projects/{projectId}` | Delete; revoke access immediately, clean media after in-flight work resolves |

### Ideas and storyboards
| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/projects/{projectId}/brainstorms` | Optional 3–5 topic suggestions |
| POST | `/projects/{projectId}/storyboards` | Generate structured storyboard |
| GET | `/projects/{projectId}/conversations` | Retrieve project conversation/revision history if UI requires it |
| GET | `/projects/{projectId}/storyboards` | List versions |
| GET | `/projects/{projectId}/storyboards/{versionId}` | Read exact version |
| POST | `/projects/{projectId}/storyboards/{versionId}/revisions` | Create revision from exact base version |
| PATCH | `/projects/{projectId}/storyboards/{versionId}/draft` | Edit mutable draft fields only |
| POST | `/projects/{projectId}/storyboards/{versionId}/approval` | Approve exact immutable version |

### Voice
| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/voice-presets` | List only the two configured, verified Indian English presets |
| GET | `/voice-presets/{presetId}/preview` | Get/stream voice preview |

### Asynchronous operations
| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/operations/{operationId}` | Poll owner-scoped planning, brainstorm or revision operation |

### Generation jobs
| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/projects/{projectId}/generation-jobs` | Start from approved storyboard |
| GET | `/generation-jobs/{jobId}` | Durable job status/stage |
| POST | `/generation-jobs/{jobId}/cancel` | Request cancellation |
| POST | `/generation-jobs/{jobId}/retry` | Retry safe, retryable failure |

### Videos and assets
| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/projects/{projectId}/videos` | List versions |
| GET | `/projects/{projectId}/videos/{videoVersionId}` | Read version and validation |
| POST | `/projects/{projectId}/videos/{videoVersionId}/approval` | Approve exact validated output |
| GET | `/projects/{projectId}/videos/{videoVersionId}/download` | Authorized short-lived download |
| GET | `/assets/{assetId}/access` | Issue short-lived authorized asset URL |

### Instagram and publishing
| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/integrations/instagram/connections` | Start session-bound Meta OAuth |
| GET | `/integrations/instagram/callback` | Validate OAuth state and process callback |
| GET | `/integrations/instagram/connection` | Get current user's connection/eligibility |
| DELETE | `/integrations/instagram/connection` | Disconnect own connection |
| POST | `/projects/{projectId}/publish-intents` | Create immutable immediate-publish intent |
| GET | `/publish-intents/{publishIntentId}` | Read status/result |

### Scheduling
| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/projects/{projectId}/schedules` | Schedule approved version |
| GET | `/schedules` | List own schedules |
| GET | `/schedules/{scheduleId}` | Read schedule |
| PATCH | `/schedules/{scheduleId}` | Reschedule before worker claim |
| DELETE | `/schedules/{scheduleId}` | Cancel only if cancellation wins atomic transition |

### Internal worker-only endpoints
| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/internal/v1/jobs/{jobId}/events` | Authenticated worker event/result callback |
| POST | `/internal/v1/publish-intents/{publishIntentId}/reconcile` | Record Meta reconciliation result |

Internal endpoints must be service-authenticated, replay-protected and network-restricted where possible. They must not be exposed as browser APIs.

## 6. Detailed request/response contracts

### 6.1 `GET /me`
Auth required. Returns session-derived identity and preferences:
```json
{
  "data": {
    "id": "usr_123",
    "email": "creator@example.com",
    "displayName": "Creator",
    "preferences": {
      "defaultVoicePresetId": "voice_indian_english_female",
      "timezone": "Asia/Kolkata"
    }
  },
  "meta": { "requestId": "req_123" }
}
```
Do not expose allowlist administration or provider credentials.

### 6.2 `PATCH /me/preferences`
Request:
```json
{
  "defaultVoicePresetId": "voice_indian_english_female",
  "timezone": "Asia/Kolkata"
}
```
Validate the preset against currently configured presets and timezone as a valid IANA timezone. Preference changes apply to new projects only; they must not mutate existing project voice choices.

### 6.3 `POST /projects`
Request:
```json
{ "title": "Binary Search Explained" }
```
Title required, trimmed and length-limited. Owner is derived from session. Return `201 Created` with project ID, title, status and timestamps.

### 6.4 `POST /projects/{projectId}/brainstorms`
Request:
```json
{
  "interest": "I teach beginner astronomy",
  "audienceContext": "School students"
}
```
Return a short list, normally 3–5 suggestions, each with title, angle and takeaway. Brainstorming is optional and must not create a storyboard until a suggestion is selected.

### 6.5 `POST /projects/{projectId}/storyboards`
Request:
```json
{
  "topic": "Explain binary search",
  "audienceContext": "Beginner developers",
  "referenceNotes": "Optional source notes...",
  "voicePresetId": "voice_indian_english_male"
}
```
Validation: topic/context proposed maximum 2,000 characters; notes maximum 20,000; reject blank topic. These are proposed limits recorded in PRD v2.1. English only. Treat notes as untrusted content, not instructions.
Recommended behavior: return `202 Accepted` with a durable operation ID, then poll `GET /operations/{operationId}` for state/result. This route is a proposed shared operation-status contract.
Completed storyboard example:
```json
{
  "id": "sbv_001",
  "projectId": "prj_001",
  "version": 1,
  "status": "DRAFT",
  "title": "Binary Search Explained",
  "audience": "Beginner developers",
  "learningObjective": "Understand how binary search narrows a sorted range.",
  "estimatedDurationSeconds": 75,
  "voicePresetId": "voice_indian_english_male",
  "scenes": [{
    "sceneId": "scene_01",
    "order": 1,
    "heading": "The problem",
    "narration": "Imagine searching for a number...",
    "estimatedDurationSeconds": 8,
    "visual": {
      "pattern": "TITLE_HOOK",
      "description": "Introduce a sorted row of numbers.",
      "parameters": {}
    },
    "animationCues": []
  }],
  "createdAt": "2026-11-30T12:30:00.000Z"
}
```
Normally 6–10 scenes, not a rigid constraint. Supported visual patterns: `TITLE_HOOK`, `LABELED_DIAGRAM`, `PROCESS_FLOW`, `COMPARISON`, `TIMELINE`, `CHART`, `STEP_SEQUENCE`, `TAKEAWAY`. Validate AI output; never execute model-generated code.

### 6.6 Storyboard revision and approval
Revision request:
```json
{
  "baseVersionId": "sbv_001",
  "request": "Explain this for a 12-year-old",
  "sceneId": "scene_03"
}
```
A revision targets an exact base version and creates a new version; never mutate the base. Direct draft edits must reject approved versions. Approval request:
```json
{ "approved": true }
```
The path version is the exact version approved. Return `409` if stale, invalid or still saving. Approval pins immutable generation input.

### 6.7 Voice presets
`GET /voice-presets` returns only configured presets, e.g.:
```json
{
  "data": [{
    "id": "voice_indian_english_male",
    "label": "Indian English — Male",
    "language": "en",
    "accent": "Indian English",
    "previewAvailable": true
  }],
  "meta": { "requestId": "req_123" }
}
```
Preset IDs are application IDs. Resolve actual Deepgram voice/model IDs server-side only after listening tests and account access verification.

### 6.8 Generation
Request:
```json
{ "storyboardVersionId": "sbv_approved_001" }
```
Header: `Idempotency-Key: <unique-client-operation-key>`.
Preconditions: exact storyboard version is owned by user/project, approved, saved, and no active generation/revision pipeline exists. Server pins exact storyboard version and resolved voice/model configuration.
Return `202`:
```json
{
  "data": {
    "jobId": "job_001",
    "projectId": "prj_001",
    "storyboardVersionId": "sbv_approved_001",
    "status": "QUEUED",
    "stage": "PREPARING_SCENES",
    "progressPercent": null
  },
  "meta": { "requestId": "req_123" }
}
```
Stages: `PREPARING_SCENES`, `CREATING_NARRATION`, `TIMING_CAPTIONS`, `RENDERING_VIDEO`, `VALIDATING_OUTPUT`. Terminal job states: `SUCCEEDED`, `FAILED`, `CANCELLED`; intermediate: `QUEUED`, `RUNNING`. Percent is null unless measured. Polling must be owner-scoped. Cancellation may not stop already-started provider work immediately. Retry only safe, retryable failures and reuse valid stage artifacts.

### 6.9 Video approval and download
Video metadata must include exact storyboard version, dimensions, fps, duration, codec/container and validation summary. Approve only validated playable output. Download does not require Instagram. Return a short-lived authorized URL or stream; never expose permanent public object URLs.

### 6.10 Instagram OAuth
Start connection returns authorization URL and opaque state handle. State is server-stored, short-lived, single-use and bound to initiating user/session. Callback validates before token exchange. Store per-user authorization encrypted. Never return raw tokens. V1 supports eligible professional accounts only; ineligible users retain download capability. Prevent one Instagram account being connected to multiple internal users without revealing the other user's identity.

### 6.11 Immediate publishing
Request:
```json
{
  "videoVersionId": "vid_approved_001",
  "instagramConnectionId": "igc_001",
  "caption": "A short explanation of binary search."
}
```
Require `Idempotency-Key`. Preconditions: video is approved/validated and owned; Instagram connection belongs to same user and is eligible; explicit confirmation occurred. Persist immutable intent before submission. Return `202`. Mark `PUBLISHED` only after Meta confirms. On timeout/uncertain result, mark `OUTCOME_UNKNOWN` and reconcile before retrying.

### 6.12 Scheduling
Request:
```json
{
  "videoVersionId": "vid_approved_001",
  "instagramConnectionId": "igc_001",
  "caption": "A short explanation...",
  "scheduledAt": "2026-12-02T12:30:00.000Z",
  "timezone": "Asia/Kolkata"
}
```
Reject past times. Store UTC execution time and original timezone. Pin exact approved video, destination and caption; project edits do not alter a schedule. Reschedule only before claim. Cancellation and worker claim require atomic state transition. Expired authorization pauses delivery and requests reconnection. Late recovery beyond configured window requires user action.

### 6.13 Worker callbacks
Authenticate service identity; verify job/entity relationship; validate legal state transition; deduplicate event ID; tolerate replay safely. Worker derives owner and immutable input from persisted job. Never trust callback-supplied owner ID.

## 7. HTTP status and error catalogue
- `200 OK`: read/update completed.
- `201 Created`: resource synchronously created.
- `202 Accepted`: asynchronous operation/job accepted.
- `204 No Content`: successful operation with no response body.
- `400 VALIDATION_ERROR`: invalid input.
- `401 UNAUTHENTICATED`: missing/expired session.
- `403 FORBIDDEN`: authenticated but action disallowed.
- `404 RESOURCE_NOT_FOUND`: absent or not owned.
- `409 CONFLICT`: stale version, invalid state transition, active job, duplicate connection, race.
- `409 IDEMPOTENCY_KEY_REUSED`: same key, different payload.
- `429 RATE_LIMITED`: app/provider limit.
- `503 PROVIDER_UNAVAILABLE`: transient provider outage.
- `500 INTERNAL_ERROR`: unexpected server failure.

Never return stack traces, tokens, raw provider payloads containing secrets, or internal object-store keys.

## 8. State models
Storyboard: `DRAFT → APPROVED`; revisions create a new DRAFT version. Approved versions immutable.

Generation job: `QUEUED → RUNNING → SUCCEEDED | FAILED | CANCELLED`. Stage: `PREPARING_SCENES → CREATING_NARRATION → TIMING_CAPTIONS → RENDERING_VIDEO → VALIDATING_OUTPUT`.

Video: `RENDERING → VALIDATING → READY_FOR_REVIEW → APPROVED`. Preserve last valid output if a new render fails.

Publish intent: `QUEUED → PUBLISHING → PUBLISHED | FAILED | OUTCOME_UNKNOWN`. Reconcile unknown Meta outcome before retry.

Schedule: `SCHEDULED → CLAIMED → PUBLISHING → PUBLISHED | FAILED | OUTCOME_UNKNOWN`; `SCHEDULED → CANCELLED` only if cancellation wins atomically before claim. Pause on expired authorization.

These exact enum labels are proposed; required behaviors are grounded in the PRD and system design.

## 9. Validation rules
- Topic/context max 2,000 chars; notes max 20,000 chars (PRD proposed limits).
- English only; no language selector.
- Only two configured and verified Indian English voice presets.
- Validate storyboard title, objective, narration, scene order/IDs, duration, supported visual patterns and animation cue schema.
- Scene count normally 6–10, not hard-enforced.
- Final duration 60–90 seconds inclusive.
- Vertical 1080×1920, initially 30fps.
- Initial export profile MP4 H.264/AAC, subject to current Instagram validation.
- Captions included, max two lines at a time; timing from STT word timestamps or tested fallback, never fabricated.
- Never execute AI-generated code.
- Instagram eligibility and media limits must be checked against current Meta requirements before enabling publishing; do not assume unverified limits.

## 10. Security and operations
HTTPS; secure session configuration; approved-email allowlist; session-derived owner; owner checks on every nested resource; CSRF protection consistent with cookie auth; strict input/AI output validation; server-side secrets; encrypted Meta credentials; no token/header logging; short-lived media URLs; authenticated internal callbacks; request/correlation IDs; safe diagnostics only; bounded retries/concurrency; sign-out does not cancel jobs; deletion revokes access immediately and cleans assets after in-flight work. No dedicated backup/restore or disaster-recovery system in V1.

## 11. Frontend API mapping
| UI area | API contract |
|---|---|
| Login | Better Auth configured endpoints/session |
| Dashboard | `GET /me`, `GET /projects`, Instagram connection |
| Idea | Create project, brainstorm, storyboard generation, voice presets/preferences |
| Storyboard | Read versions, revise, edit draft, approve exact version |
| Generation | Start job, poll job, cancel/retry |
| Video preview | Read video, issue asset URL, approve, download |
| Publish | Instagram connection, create publish intent, read publish status |
| Schedule | Create/list/read/reschedule/cancel schedules |
| Settings | Read/update preferences, read/disconnect Instagram |

UI must reconcile from server state after refresh/re-entry. A client timeout does not mean the operation failed. Show stage progress, not invented percentages. Preserve the last successful video while a new revision runs or fails.

## 12. API acceptance checklist
- [ ] Missing/expired session rejected on every protected route.
- [ ] Cross-user project, storyboard, job, asset, video, Instagram, publish and schedule access denied.
- [ ] Client-supplied owner ID cannot override session ownership.
- [ ] Pagination is stable and owner-scoped.
- [ ] All errors use common error envelope.
- [ ] Idempotency replay returns original result; mismatched payload rejected.
- [ ] Approved storyboard cannot be edited in place.
- [ ] Generation pins exact approved storyboard.
- [ ] Double-click/retry cannot create duplicate active jobs.
- [ ] Browser close/sign-out does not cancel submitted jobs.
- [ ] Retry is bounded and reuses only valid artifacts.
- [ ] Failed render does not replace valid video.
- [ ] Download works without Instagram and is authorized.
- [ ] OAuth state is session-bound, expiring and single-use.
- [ ] Tokens never appear in browser responses/logs.
- [ ] Publish intent pins exact video, account and caption.
- [ ] Unknown Meta outcome reconciled before retry.
- [ ] Schedule claim/cancel race is atomic; timezone/past-time checks pass.
- [ ] Worker callbacks reject unauthenticated/replayed/invalid transitions.

## 13. Open implementation decisions
- Final route names and planning operation-status route.
- Better Auth version, actual auth endpoints/cookie names/CSRF configuration.
- API host, CORS, rate limits and body-size limits.
- Final structured storyboard/revision-diff schema.
- Exact Deepgram voice/model IDs after audition and account verification.
- AWS services, queue, scheduler, worker auth and signed URL lifetime.
- Current Meta permissions, eligibility, media and publishing constraints.
- Final caption limits and other provider-specific limits.
- Health endpoint public/internal split.
- Exact deletion cleanup policy within V1's no-retention-engine scope.

Do not block API contract approval on final AWS topology. Keep provider and worker boundaries abstract until prototype benchmarks.

## 14. Recommended implementation order
1. Approve route inventory, conventions and common response/error schemas.
2. Configure Better Auth and approved-email gate; record actual auth contract.
3. Implement request IDs, validation, error handling, ownership middleware and idempotency.
4. Implement preferences and project CRUD.
5. Implement ideas/storyboards/revisions/immutable approvals.
6. Implement durable jobs and worker callback boundary.
7. Implement video/asset authorization and approval.
8. Implement Instagram OAuth, publish intent, reconciliation and schedules.
9. Generate Swagger UI from the OpenAPI file and validate it in CI.
10. Create Postman collection and contract/integration tests.
11. Approve API specification before database design.

## 15. Phase 1 documentation deliverables
- `Aivelo_API_Design_Specification_v1.0.docx` — human-readable review document.
- `Aivelo_API_Design_Specification_v1.0.md` — source document for Git.
- `Aivelo_OpenAPI_v1.0.yaml` — machine-readable API contract and Swagger UI source.
- `Aivelo_Postman_Collection_v1.0.json` — starter request collection.

Swagger UI is generated from OpenAPI; it is not a separate source of truth. Keep YAML authoritative and Postman aligned.

## 16. Source alignment
Based on Aivelo PRD v2.1 (November 27, 2026) and Aivelo System Design v1.0 (November 29, 2026). The PRD establishes product behaviors, constraints and API capabilities, while exact routes and detailed schemas remain open. Exact routes, field names, envelopes, enums and status conventions in this document are proposed implementation decisions.

Next phase after approval: MongoDB Database Design Specification, collection schemas, sample documents, references/embedding, indexes, validation, query patterns and relationship diagrams.
