# Aivelo — Final Implementation Phase: Instagram Delivery & Internal V1 Verification
## Phase 2 + Phase 3 Engineering Specification

**Version:** 1.0  
**Date:** December 1, 2026  
**Status:** Proposed final implementation and verification blueprint  
**Based on:** PRD v2.1, System Design v1.0, API Design v1.0, MongoDB Database Design v1.0, Workflow & State Design v1.0, and Phase 1 Idea-to-Export Implementation Design v1.0.

---

## 1. Purpose

This document completes the implementation documentation sequence for Aivelo V1. It defines the remaining work after Phase 1:

- **Phase 2 — Instagram Delivery:** connect each creator's Instagram account, publish an approved video immediately, schedule a post, reschedule/cancel safely, handle authorization expiry and reconcile uncertain provider outcomes.
- **Phase 3 — Internal V1 Verification:** verify the complete product across representative content, user isolation, media authorization, job recovery, duplicate prevention, scheduling/timezone behavior and internal creator workflows.

This is a design and verification plan. It does not claim that Meta access, publishing, deployment or testing has already been completed.

## 2. Product boundaries

### Included
- One Instagram connection per user
- Meta OAuth connection and callback
- Account eligibility and permission checks
- Explicit Post now confirmation
- Scheduling, rescheduling and cancellation
- Durable publish intents and schedule records
- Atomic worker claims and duplicate prevention
- Publish outcome reconciliation
- Authorization expiry/reconnect flow
- User-facing publish status and confirmed post link when available
- End-to-end internal V1 acceptance testing

### Excluded
- Other social platforms
- Instagram Stories, carousels and bulk publishing
- Shared publishing destinations
- Unattended content creation-to-publishing
- Billing, credits, subscription management or analytics dashboard
- Public registration or public commercial launch
- Automated content research from arbitrary websites

Instagram is the only V1 publishing destination. Each user connects their own account; no shared account is assumed.

## 3. Preconditions and Phase 2 entry criteria

Phase 2 must not begin until Phase 1 provides:
- Authenticated, owner-scoped user sessions.
- Private projects and asset authorization.
- Immutable storyboard and video versions.
- A validated, playable MP4 export.
- Explicit video approval.
- Durable job/operation state and idempotent command handling.
- A secure way to retrieve the approved video from private object storage.

A publish request must reference an exact approved video version. It must never publish a draft, an unvalidated render, or whichever file happens to be newest.

## 4. Phase 2 — Instagram delivery architecture

```mermaid
flowchart LR
  UI[React Publish screen] --> API[Express API]
  API --> AUTH[Better Auth session]
  API --> DB[(MongoDB)]
  API --> META[Meta OAuth/API adapter]
  API --> Q[Durable dispatch]
  Q --> W[Publishing worker]
  W --> DB
  W --> OBJ[Private video object storage]
  W --> META
  META --> IG[Instagram]
  W --> REC[Outcome reconciliation]
  REC --> DB
  UI --> API
```

This is a logical architecture. The existing backend remains a modular monolith with a background worker. Do not create a separate publishing microservice without a measured need.

### Backend modules

| Module | Responsibility |
|---|---|
| Instagram connection | OAuth initiation/callback, account identity and connection status |
| Token manager | Secure token persistence, expiry metadata and refresh/reconnect behavior supported by Meta |
| Eligibility checker | Verify account type, permissions, media requirements and publish capability |
| Publish intent | Persist exact approved video, destination and caption before external work |
| Schedule manager | Create, reschedule, cancel and query scheduled posts |
| Publishing worker | Claim work, submit media, record provider identifiers and results |
| Reconciliation | Resolve timeouts/unknown outcomes before any retry |
| Status API | Expose safe, owner-scoped state to the frontend |

## 5. Instagram OAuth connection workflow

```mermaid
sequenceDiagram
  participant U as Creator
  participant FE as React
  participant API as Express API
  participant DB as MongoDB
  participant M as Meta
  U->>FE: Click Connect Instagram
  FE->>API: Start OAuth
  API->>DB: Store one-time state bound to user/session
  API-->>FE: Authorization URL
  FE->>M: Redirect to Meta authorization
  M-->>API: OAuth callback with code and state
  API->>DB: Validate state, expiry and ownership
  API->>M: Exchange code and fetch account details
  M-->>API: Token and account metadata
  API->>DB: Store encrypted credential and connection metadata
  API-->>FE: Redirect to connection result
  FE->>API: Fetch connection status
  API-->>FE: Connected account identity and status
```

### Requirements
1. Only an authenticated user may start connection.
2. Generate a cryptographically strong, one-time OAuth state value.
3. Bind state to the initiating user/session and expire it after a short configured period.
4. Validate state on callback and reject missing, reused, expired or mismatched state.
5. Exchange the authorization code server-side.
6. Fetch and validate the Instagram account identity and required publishing eligibility.
7. Persist credentials encrypted at rest using the selected secret/encryption approach.
8. Never expose access tokens or client secrets to React.
9. Store token expiry and granted-scope metadata where available.
10. Redirect to a safe application URL; do not trust arbitrary callback return URLs.

Exact Meta products, account prerequisites, permission names, review requirements, token behavior and API versions must be verified against the current Meta documentation and the app's actual access. Do not assume every Instagram account is eligible.

### Connection states

| State | Meaning | User action |
|---|---|---|
| `DISCONNECTED` | No active connection | Connect Instagram |
| `CONNECTING` | OAuth flow initiated | Complete authorization |
| `CONNECTED` | Connection validated | Publish/schedule |
| `INELIGIBLE` | Account or permissions do not meet requirements | Show specific remediation |
| `EXPIRED` | Credential is no longer usable | Reconnect/reauthorize |
| `REVOKED` | Access removed by user/provider | Reconnect |
| `ERROR` | Connection could not be verified | Retry or reconnect |

The exact persisted enum must be synchronized with API and database contracts.

## 6. Publish-now workflow

```mermaid
sequenceDiagram
  participant U as Creator
  participant UI as React
  participant API as Express API
  participant DB as MongoDB
  participant W as Worker
  participant M as Meta
  U->>UI: Select Post now
  UI->>API: Validate request
  API->>DB: Verify owner, connection and approved video
  API-->>UI: Show confirmation details
  U->>UI: Confirm account, video and caption
  UI->>API: Create publish intent + idempotency key
  API->>DB: Persist immutable intent
  API-->>UI: 202 Accepted + intent ID
  API->>W: Dispatch durable work
  W->>DB: Atomically claim intent
  W->>M: Submit media/publish request
  M-->>W: Provider response or uncertain timeout
  W->>DB: Persist result/provider identifiers
  UI->>API: Poll intent status
  API-->>UI: Publishing / Published / Failed / Outcome unknown
```

### Publish confirmation must show
- Connected Instagram account identity
- Exact approved video version and preview
- Caption to be submitted
- Any available thumbnail/cover information required by the supported publishing flow
- Clear Post now confirmation

### Immutable publish intent
Persist at least:
- Owner ID
- Project ID
- Approved video version ID
- Asset ID and immutable content identity/checksum where practical
- Instagram connection ID/destination identity
- Exact caption submitted
- Request/idempotency key
- Creation time and initiating user/session audit metadata
- Provider operation/container/media identifiers when returned
- State, error category and reconciliation metadata

After submission begins, do not silently mutate the video, destination or caption payload associated with that intent. A changed caption or destination requires a new confirmed intent according to the API contract.

## 7. Publishing state and failure handling

### Publish intent lifecycle

`QUEUED → CLAIMED → PUBLISHING → PUBLISHED`

Failure/exception paths:
- `QUEUED → CANCELLED` only before claim/submission.
- `CLAIMED → QUEUED` only through safe lease recovery before an external side effect.
- `PUBLISHING → FAILED` only when the provider outcome is known to have failed.
- `PUBLISHING → OUTCOME_UNKNOWN` when the request may have succeeded but the response is unavailable/ambiguous.
- `OUTCOME_UNKNOWN → PUBLISHED` after reconciliation confirms success.
- `OUTCOME_UNKNOWN → FAILED` only after reconciliation establishes failure/no publication and retry is safe.
- `OUTCOME_UNKNOWN → NEEDS_ATTENTION` when automated reconciliation cannot establish a reliable result.

Never blindly retry an uncertain publish. This is a release-critical duplicate-prevention rule.

### Failure matrix

| Failure | Required behavior |
|---|---|
| OAuth denied/cancelled | Keep disconnected; show a clear message; allow retry |
| Invalid/reused OAuth state | Reject callback; do not store credentials |
| Account ineligible | Mark ineligible; explain required account/permission remediation |
| Token expired/revoked | Stop new publishing; mark connection state; prompt reconnect |
| Media URL inaccessible | Fail before provider submission where possible; verify asset authorization |
| Media validation failure | Do not submit; report supported media requirement |
| Meta rate limit/transient error | Apply bounded retry only when outcome is known safe |
| Provider validation error | Mark known failure; show safe actionable error |
| Timeout before request is sent | Retry only when worker can prove no external side effect occurred |
| Timeout after request may have reached Meta | Mark `OUTCOME_UNKNOWN`; reconcile before retry |
| Worker crash after provider success | Recover by reconciliation using persisted identifiers/evidence |
| User disconnects account with pending schedules | Warn; apply defined pause/cancel behavior; do not silently publish |

Provider-specific error mapping and reconciliation evidence must be validated with the actual Meta API access.

## 8. Reconciliation strategy

Reconciliation is a required workflow, not a generic retry.

1. Mark the intent `OUTCOME_UNKNOWN` when the provider result cannot be established.
2. Persist request time, account, video identity, known provider IDs and last known stage.
3. Query the provider using supported identifiers/status mechanisms where available.
4. If publication is confirmed, persist `PUBLISHED`, provider post ID/permalink and timestamp.
5. If non-publication is confirmed, mark a known failure and decide whether a bounded retry is safe.
6. If evidence remains ambiguous, move to `NEEDS_ATTENTION` for operator/user resolution.
7. Do not create a second publish intent automatically as a substitute for resolving the first.

Do not assume Meta offers a universal idempotency key or lookup capability for every publish step. Verify the exact endpoint behavior and available identifiers before implementation.

## 9. Scheduling workflow

### Create schedule
1. Creator selects an approved video and Instagram destination.
2. Creator edits the caption.
3. Creator selects date/time and timezone.
4. API validates the selected instant is in the future according to the chosen policy.
5. API stores scheduled time in UTC and original IANA timezone (for example `Asia/Kolkata`).
6. Schedule pins the exact approved video version, asset, destination and caption.
7. API returns the persisted schedule and status.

### Time handling
- Store execution instant in UTC.
- Store IANA timezone separately for display and user intent.
- Do not store only a local clock string.
- Validate daylight-saving gaps/ambiguities for timezones that observe DST.
- Display the timezone beside scheduled time.
- Define a clear policy for schedules whose execution time is missed while workers/provider access are unavailable.
- Do not silently publish late unless the user-approved policy permits it.

### Schedule state lifecycle

`SCHEDULED → CLAIMED → PUBLISHING → PUBLISHED`

Other states:
- `SCHEDULED → CANCELLED`
- `SCHEDULED → PAUSED` when authorization or eligibility blocks execution
- `PAUSED → SCHEDULED` after successful reconnect/validation and policy checks
- `CLAIMED → SCHEDULED` only if the worker has not begun an external side effect and lease recovery is safe
- `PUBLISHING → OUTCOME_UNKNOWN` when provider outcome is ambiguous
- `PUBLISHING → FAILED` for known failure

### Reschedule
- Allowed only while `SCHEDULED` and before atomic claim.
- Validate new future instant/timezone.
- Update the schedule atomically.
- Return conflict if a worker has already claimed it.

### Cancel
- Allowed only while `SCHEDULED` and before claim.
- Cancellation and worker claim must compete through one atomic conditional update.
- Exactly one wins.
- If claim wins first, explain that cancellation is no longer guaranteed and show current publish status.

### Atomic claim/cancel invariant

The schedule worker claims only a record that still matches:
- schedule ID
- `status = SCHEDULED`
- due time reached
- not cancelled
- eligible connection state

Cancellation updates only a record that still matches `status = SCHEDULED`. Use MongoDB atomic conditional updates; do not implement as a read-then-write pair.

## 10. Instagram disconnect and authorization expiry

Before disconnect:
- Show the connected account.
- Warn if schedules are pending.
- Explain that pending schedules may be paused or cancelled according to the documented policy.
- Require confirmation.

On token expiry/revocation:
- Mark connection as unusable.
- Do not attempt publishing with stale credentials indefinitely.
- Pause affected future schedules and surface a reconnect action.
- Preserve schedule payload and exact video reference.
- After reconnect, revalidate eligibility and require explicit resume behavior where appropriate.

The product must not switch a schedule to another user's Instagram account.

## 11. Phase 2 data mapping

Use the existing MongoDB Database Design as the source of truth.

| Collection | Responsibility |
|---|---|
| `instagramConnections` | Owner, account identity, encrypted credential reference/data, expiry, scopes, connection state |
| `oauthStates` | Short-lived one-time OAuth state and initiating owner/session binding |
| `publishIntents` | Immutable publish request, lifecycle, provider identifiers and reconciliation |
| `schedules` | Exact approved video/destination/caption/time and schedule lifecycle |
| `idempotencyRecords` | Duplicate command protection |
| `operationEvents` | State transitions and diagnostic history |
| `assets` / `videoVersions` | Approved video asset reference and immutable version metadata |
| `projects` | Owner-scoped project context |

Every collection query must include owner scope. Validate that video, project, asset and Instagram connection all belong to the same owner before creating an intent or schedule.

## 12. Phase 2 API integration

Use the existing API Design Specification and OpenAPI contract as the canonical contract. Expected route groups include:
- Start Instagram OAuth
- Handle Meta OAuth callback
- Read connection status
- Disconnect/reconnect connection
- Validate publishing eligibility
- Create immediate publish intent
- Read publish intent status
- Create schedule
- List schedules
- Reschedule schedule
- Cancel schedule
- Read publish history/status

Do not create a second competing API schema. Final method names, paths, payloads, response envelopes and enums must be reconciled with the existing OpenAPI file before coding.

All mutating commands require authenticated owner scope. Use idempotency keys for publish/schedule creation and optimistic/conditional state transitions for schedule mutation.

## 13. Frontend implementation

### Instagram connection area
- Disconnected state with Connect Instagram action.
- Connecting state with clear waiting/cancel behavior.
- Connected account identity and connection status.
- Ineligible/expired/revoked state with actionable reconnect instructions.
- Disconnect confirmation that warns about pending schedules.

### Publish screen
- Approved video preview.
- Connected destination identity.
- Editable caption.
- Post now and Schedule actions.
- Explicit final confirmation.
- Status: queued, publishing, published, failed, outcome unknown, needs attention.

### Schedule screen
- Date/time picker and timezone display.
- Scheduled list with video, destination, caption summary and time.
- Reschedule/cancel actions only when allowed by state.
- Clear conflict feedback when worker claim wins a race.

Never show a publish as successful until the backend has persisted a confirmed result.

## 14. Phase 3 — Internal V1 verification

Phase 3 is a structured verification cycle for the entire product, not a new customer-facing feature phase.

### Test groups

#### A. Representative content quality
Use at least the three content types already selected for pipeline proof:
- Process explanation
- Comparison
- Abstract concept

Verify:
- Narration clarity and pronunciation
- Scene relevance and explanatory value
- Caption synchronization/readability
- Visual hierarchy and safe margins
- 60–90 second duration
- No missing assets or broken transitions
- Consistent output across both approved voice presets

#### B. Workflow and version integrity
- Brainstorming is optional.
- Storyboard review and approval are mandatory before generation.
- Approved storyboard is immutable.
- Every job pins one exact approved storyboard version.
- Video review and approval are mandatory before publishing.
- A new render does not overwrite the last successful video.
- Scheduled/publish intent remains pinned to its approved video version.

#### C. User isolation and security
Create at least two separate approved internal test users.

Verify User A cannot:
- List/read User B's projects.
- Read or modify User B's conversations/storyboards.
- Read User B's generation jobs or operation events.
- Access User B's media assets through guessed IDs or URLs.
- Use User B's Instagram connection.
- Read User B's publish intents or schedules.

Also verify:
- Session expiry and sign-out behavior.
- Approved-email allowlist enforcement.
- OAuth state ownership and one-time use.
- No tokens/secrets in browser responses or logs.
- Temporary media access expires and is owner-authorized.

#### D. Worker reliability
- Close browser during brainstorming/storyboard generation.
- Close browser during each generation stage.
- Restart worker during a job.
- Simulate provider timeout and rate limit.
- Simulate malformed Gemini output.
- Simulate STT mismatch.
- Simulate render failure and invalid output.
- Verify checkpoint recovery and bounded retry.
- Verify cancellation behavior and no orphaned active job.
- Verify previous successful video remains available.

#### E. Publishing correctness
- Connect eligible test account.
- Deny/cancel OAuth.
- Attempt connection with ineligible account/permissions.
- Publish an approved video.
- Verify exact account, video version and caption.
- Simulate known provider failure.
- Simulate timeout after request may have reached provider.
- Confirm `OUTCOME_UNKNOWN` reconciliation before retry.
- Verify no duplicate unintended posts.
- Verify provider post identifier/permalink only shown when confirmed.

#### F. Scheduling and timezone correctness
- Schedule future post.
- Reject past time according to configured policy.
- Verify UTC storage and IANA timezone display.
- Test timezone offset and daylight-saving edge cases where applicable.
- Reschedule before claim.
- Cancel before claim.
- Race cancellation against worker claim; verify exactly one wins.
- Expire/revoke token before due time and verify pause/reconnect flow.
- Simulate missed scheduler execution and verify explicit late policy.
- Restart scheduler/worker and verify due schedules are recovered without duplicates.

#### G. Deployment and operations
- Verify CI runs lint, type checks, unit and integration tests.
- Verify deployment environment secrets are configured outside source control.
- Verify worker and API logs can be correlated.
- Verify job queue age, job failures, render time and provider failures are observable.
- Verify no secret values are written to logs.
- Verify rollback/redeployment does not duplicate queued publishing work.

## 15. Acceptance criteria and release blockers

### Phase 2 exit criteria
- Each approved user can connect their own eligible Instagram account.
- OAuth state is one-time, expiring and owner-bound.
- Credentials remain server-side and are protected at rest.
- User can publish an explicitly approved video immediately.
- User can schedule, reschedule and cancel within allowed states.
- Schedule stores UTC instant and original timezone.
- Schedule and worker claim/cancel race is atomic.
- Publishing is pinned to exact approved video, destination and caption.
- Authorization expiry/revocation is surfaced and handled safely.
- Unknown provider outcome is reconciled before retry.
- No duplicate unintended publication occurs in tested failure cases.

### Phase 3 exit criteria
- PRD internal evaluation targets are measured on the supported evaluation set.
- At least 80% of evaluated outputs are judged usable after at most two revision rounds.
- Generation success target is at least 95% on the supported evaluation set.
- Every approved export is 60–90 seconds.
- Hands-on creator time is measured, with the PRD initial evaluation target at or below 10 minutes median excluding generation waits.
- Publishing correctness is 100% in the tested set; duplicate unintended posts are release blockers.
- User isolation and private media authorization tests pass.
- Worker restart, retry, cancellation and recovery tests pass.
- Representative process, comparison and abstract-concept videos pass review.
- Founder/approved-team workflows are completed without cross-user data exposure.

A metric that has not been measured must be reported as **not yet verified**, not assumed to have passed.

### Release blockers
- Any cross-user data or media access.
- Any publish to the wrong Instagram account.
- Any publish of an unapproved video version.
- Any duplicate unintended post.
- Blind retry of an uncertain Meta publish.
- Schedule cancellation/claim race allowing both actions to succeed.
- Exposed provider tokens/secrets.
- Unrecoverable job state or silent loss of the last successful video.
- Export outside the required duration/format constraints without a surfaced validation failure.

## 16. Operational runbook checklist

Before enabling internal publishing:
- Confirm Meta app configuration and required permissions for the actual test accounts.
- Confirm callback URLs and production redirect allowlist.
- Confirm token encryption and server-side secret configuration.
- Confirm private video asset retrieval works from the publishing worker.
- Confirm schedule worker uses atomic claims.
- Confirm uncertain publish reconciliation path.
- Confirm monitoring/logging and operator escalation path.
- Confirm internal users know how to reconnect an expired/revoked account.
- Confirm no schedule is silently redirected or published after an unapproved delay.

Before internal V1 sign-off:
- Run all Phase 1 and Phase 2 regression tests.
- Record test environment and provider/API versions.
- Record test cases, results, failures and evidence.
- Record known limitations and deferred issues.
- Obtain product-owner approval for internal V1 use.

## 17. Final delivery checklist

| Area | Deliverable | Completion evidence |
|---|---|---|
| Phase 1 | Idea-to-export workflow | End-to-end export test |
| Phase 2 | Instagram OAuth | Successful and denied OAuth tests |
| Phase 2 | Post now | Confirmed test publication |
| Phase 2 | Scheduling | Create/reschedule/cancel and due execution tests |
| Phase 2 | Reconciliation | Unknown outcome test with no duplicate |
| Phase 3 | Isolation | Two-user negative authorization suite |
| Phase 3 | Reliability | Worker restart/retry/cancel suite |
| Phase 3 | Content quality | Reviewed representative video set |
| Phase 3 | Security | Secret/token/media access review |
| Phase 3 | Internal sign-off | Recorded acceptance review |

## 18. Remaining technical decisions

The source design intentionally leaves these items for verification:
- Exact Meta API product, endpoint versions, permission names and account eligibility.
- Supported provider lookup/reconciliation mechanism for uncertain publish outcomes.
- Token refresh/reconnect support and exact credential lifecycle.
- Exact AWS scheduler/queue/worker deployment topology.
- Lease duration, heartbeat and retry/backoff configuration.
- Late schedule policy.
- Operational alert thresholds and retention settings.
- Final internal test account availability and provider approval status.

Record each verified decision in an ADR/configuration and keep API, MongoDB and state-machine enums synchronized.

## 19. Final V1 completion definition

Aivelo V1 is ready for internal use when an approved creator can reliably move through:

**Idea → Review storyboard → Generate and review video → Publish or schedule**

The workflow must preserve individual ownership, immutable approvals, private media access, durable background processing and safe external publishing. The product remains internal-only; passing this plan does not imply public-launch readiness.

---

**Document control:** Aivelo — Phase 2 Instagram Delivery + Phase 3 Internal V1 Verification, v1.0.  
**Status:** Final remaining implementation design blueprint; execution and evidence are still required.
