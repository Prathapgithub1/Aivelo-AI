# Aivelo — System Design Document

**Version:** 1.0  
**Date:** November 29, 2026  
**Based on:** Aivelo PRD v2.1 — November 27, 2026  
**Status:** Draft for review  
**Release:** Internal V1

## 1. Purpose

This document explains how Aivelo's parts fit together before UI/UX design and implementation. It covers the user-facing areas, backend responsibilities, data flow, provider integrations, database, media storage, background jobs, security, Instagram publishing, and implementation phases.

This is a logical design, not a final AWS deployment blueprint. The PRD leaves the exact AWS compute, queue, networking, and storage services open until the video pipeline is benchmarked.

## 2. Product overview

Aivelo turns an idea or teaching notes into a 60–90-second educational video with AI narration, explanatory motion graphics, and synchronized captions. The creator reviews the combined script and storyboard, approves generation, reviews the final video, then downloads, publishes, or schedules it for Instagram.

The four-step user journey is:

1. **Idea** — enter a topic, add notes, or brainstorm.
2. **Storyboard** — review narration and scene plan together.
3. **Video** — generate, preview, revise, approve, and download.
4. **Publish** — connect Instagram, post immediately, or schedule.

The creator must approve the storyboard before generation and the final video before publishing.

### V1 scope

| Included | Excluded |
|---|---|
| Approved internal users and private workspaces | Public registration and shared workspaces |
| Educational explainers, 60–90 seconds | General cinematic text-to-video |
| English with Indian English male/female presets | Hindi, Hinglish, multilingual output |
| Gemini storyboard and revisions | Automatic open-web research |
| Deepgram TTS and STT timing | Voice cloning and AI avatars |
| Remotion motion graphics and captions | Full timeline editor |
| MP4 preview and download | Other social platforms, Stories, carousels |
| Individual Instagram connection, post and schedule | Bulk/unattended generation |
| One minimal visual system | Brand editor, billing, credits, analytics dashboard |

## 3. Technology baseline

| Layer | Technology | Responsibility |
|---|---|---|
| Frontend | React | Dashboard, project workspace, storyboard, preview, publishing UI |
| Backend | Node.js / Express | APIs, business rules, orchestration, provider integrations |
| Authentication | Better Auth | Sign-in, sessions, approved internal access |
| Database | MongoDB | Users, projects, versions, jobs, schedules, publishing records |
| AI planning | Google Gemini | Brainstorming, narration, structured storyboard, revisions |
| Voice | Deepgram TTS | Generate narration audio |
| Speech timing | Deepgram STT | Transcribe generated audio and return word-level timestamps |
| Rendering | Remotion | Compose motion graphics, captions, audio, MP4 |
| Media storage | AWS object storage | Store audio, video, previews, and media artifacts |
| Hosting / workers | AWS | Run app services and background work |
| CI/CD | GitHub Actions | Automated checks and deployment |
| Social publishing | Meta Instagram API | Per-user authorization, publishing, result lookup |

**Still open for implementation:** exact AWS services/topology, queue and scheduler technology, exact Gemini model and Deepgram voice/model IDs, render-worker size and concurrency. Choose these after prototype measurements.

## 4. High-level architecture

```text
                         CREATOR
                            |
                            v
                   React Web Application
              Dashboard | Project | Preview | Publish
                            |
                      HTTPS / API
                            |
                            v
                  Node.js / Express Backend
       +--------------------+----------------------+
       |                    |                      |
       v                    v                      v
 Better Auth          Project Services       Instagram OAuth
 Sessions             Ownership / Versions   Callback Handler
       |                    |                      |
       +--------------------+----------------------+
                            |
                            v
                         MongoDB
           Users | Projects | Versions | Jobs | Schedules
                            |
                            v
                  Background Job Processing
                            |
        +-------------------+--------------------+
        |                   |                    |
        v                   v                    v
      Gemini           Deepgram Adapter      Remotion Worker
   Storyboard           TTS + STT              Rendering
        |                   |                    |
        +-------------------+--------------------+
                            |
                            v
                    Output Validation
                            |
                            v
                AWS Private Media Storage
                   Audio | Captions | MP4
                            |
                   +--------+---------+
                   |                  |
                   v                  v
             Creator Preview      Publish Scheduler
                                      |
                                      v
                               Meta Instagram API
```

**In simple terms:** React shows the screens. Node.js receives actions and enforces rules. MongoDB stores project information and job state. Background workers perform slow AI and rendering tasks. AWS stores large media files. Meta is contacted only after the creator approves publishing.

## 5. Application areas and dashboard structure

This section is the handoff for UI/UX design. It defines screen purpose and required content, not pixel-level styling.

### 5.1 Sign-in

**Purpose:** Only approved internal users can access Aivelo.

- Email and password.
- Sign-in action.
- Invalid credentials and expired-session messages.
- Better Auth validates credentials and creates a session.
- Backend checks approved-email eligibility.
- After sign-in, load only that user's workspace.
- No public sign-up or team invitation flow in V1.

### 5.2 Main dashboard

**Purpose:** Let the creator find their projects and start a new video.

```text
+----------------------------------------------------------+
| AIVELO                                  Account / Settings|
+----------------------+-----------------------------------+
| Dashboard            |  Your workspace                   |
| Create Video         |                                   |
| Projects             |  [ + Create video ]               |
| Instagram            |                                   |
| Settings             |  [All] [Drafts] [Ready]            |
|                      |  [Scheduled] [Published]          |
|                      |  [Needs attention]                |
|                      |                                   |
|                      |  +-------------+ +-------------+  |
|                      |  | Project card| | Project card|  |
|                      |  | Thumbnail   | | Thumbnail   |  |
|                      |  | Status      | | Status      |  |
|                      |  +-------------+ +-------------+  |
+----------------------+-----------------------------------+
```

Dashboard components:
- **Create video:** begins the four-step flow.
- **Project cards:** title, thumbnail when available, last updated, state.
- **Filters:** All, Drafts, Ready, Scheduled, Published, Needs attention.
- **Instagram connection summary:** connected or disconnected.
- **Settings:** voice preference, timezone, account/session actions.

Only the signed-in user's projects appear. No team switcher, shared media library, billing, analytics, or brand settings.

### 5.3 Step 1 — Idea

**Purpose:** Collect the topic and context Gemini needs.

- Topic input.
- Optional pasted reference notes.
- Optional audience context.
- Optional brainstorm action.
- Indian English Male / Female voice selector with sample previews.
- **Create storyboard** button.

Backend validates and saves the input, then asks Gemini for ideas or a structured storyboard. Brainstorming is optional. PRD input limits: topic/context up to 2,000 characters and notes up to 20,000 characters.

### 5.4 Step 2 — Storyboard

**Purpose:** Let the creator approve the explanation before rendering.

Each scene card shows:
- Scene number and learning purpose.
- Narration text.
- Visual description and supported scene type.
- Representative schematic/preview.
- Estimated duration.
- Known content or visual limitations.

Also show total estimated duration, a conversational revision panel, autosave status, and **Approve & generate video**.

Each storyboard is versioned. Editing creates a new draft; an approved version is not silently mutated. The generation job uses the exact approved version. The PRD expects roughly six to ten scenes, adjusted to the topic.

### 5.5 Step 3 — Generation and video preview

During generation show these stages:
1. Preparing scenes.
2. Creating narration.
3. Timing visuals and captions.
4. Rendering video.
5. Checking output.

Do not show invented percentages. Show stage progress unless measurable progress exists.

When ready, show:
- Video player, play/pause, seek, volume.
- Captions in the video.
- Actual duration.
- Download.
- Conversational revision.
- **Approve video / Continue to publish**.

The user can leave the page while a submitted job continues on the server.

### 5.6 Step 4 — Publish

Show:
- Final video preview.
- Destination Instagram account.
- Suggested editable caption.
- Thumbnail preview.
- Download, Post now, Schedule.
- Scheduled date/time and timezone.
- Publishing state and confirmed post link, when available.

Downloading does not require Instagram. Publishing requires explicit confirmation of the account, exact video version, and caption. A timeout after submission must be reconciled before retrying to avoid duplicate posts.

### 5.7 Instagram and settings

Instagram area:
- Connect Instagram.
- Connected account identity and connection state.
- Reconnect when authorization expires.
- Disconnect with a warning about pending schedules.

Settings:
- Preferred voice preset.
- Timezone.
- Account/session actions.

Each user owns their own Instagram connection. No shared publishing destination.

## 6. Backend modules

These are logical modules inside the Node.js backend. They do not require separate microservices.

| Module | Responsibility |
|---|---|
| Authentication | Better Auth sessions and approved-user checks |
| User preferences | Voice preset and timezone |
| Project management | Create, list, read, rename, update, delete |
| Idea / brainstorming | Validate input and coordinate Gemini |
| Storyboard | Generate, validate, revise, version, approve |
| Provider adapters | Encapsulate Gemini and Deepgram API calls |
| Generation orchestrator | Create and track durable generation jobs |
| Audio and timing | TTS audio, STT transcript and timestamps |
| Timeline builder | Caption grouping and scene/animation timing |
| Rendering | Prepare Remotion input and execute render |
| Asset management | Store metadata and issue authorized temporary URLs |
| Video review | Validate output and manage approval |
| Instagram integration | OAuth, connection state, token handling, publishing |
| Scheduling | Claim due schedules and start publish jobs |
| Job status | Persist stages, retries, and user-visible errors |
| Diagnostics | Correlation IDs, stage duration, failure categories |

### Why provider adapters?

The rest of the backend should call an internal operation such as `generateNarration`, not depend on Deepgram-specific HTTP details everywhere. This keeps secrets server-side and makes provider changes easier to isolate. V1 still uses Deepgram; a multi-provider routing platform is not required.

## 7. End-to-end video generation

```text
Creator submits idea
        |
        v
Backend validates and saves input
        |
        v
Gemini creates structured storyboard
        |
        v
Backend validates schema and supported scene types
        |
        v
Creator reviews and approves exact storyboard version
        |
        v
Backend creates durable generation job
        |
        v
Deepgram TTS generates narration audio
        |
        v
Deepgram STT transcribes that generated audio
and returns word-level timestamps
        |
        v
Timeline builder reconciles transcript, captions,
scene timing and animation cues
        |
        v
Remotion renders the video
        |
        v
Output validation checks file, duration, audio,
dimensions and caption bounds
        |
        v
Video becomes Ready for creator review
        |
        v
Creator approves
        |
        +---------------------+
        |                     |
        v                     v
     Download          Instagram publishing
```

### Provider responsibilities

**Gemini**
- Creates title, audience, learning objective, scene order, narration, visual intent, supported motion pattern and estimated timing.
- Returns structured data; it does not render video.

**Deepgram TTS**
- Converts approved narration into audio.
- The backend checks that audio is present, complete, and playable.
- Store provider/model identifiers with the version.
- Preserve approved script text separately from pronunciation normalization.

**Deepgram STT**
- Runs after TTS on the generated audio.
- Returns recognized words and word-level timestamps.
- STT transcript can differ from approved text, especially for acronyms, names, numbers, and technical terms.
- Compare transcript with approved narration; do not assume they always match.

**Timeline builder**
- Combines approved storyboard, actual audio duration, word timestamps, caption phrases, transitions, and animation cues.

**Remotion**
- Renders application-controlled visual components, narration, and captions.
- V1 patterns: title/hook, labeled diagram, process flow, comparison, timeline, chart, step sequence, takeaway.
- AI returns validated scene data, never arbitrary executable code.

### Output validation

Before marking a video Ready, check:
- File exists and plays.
- MP4 with H.264 video and AAC audio, subject to platform validation.
- 1080 × 1920 resolution.
- 60–90 seconds inclusive.
- Audio is present and complete.
- Captions stay within the safe area.

A failed render must not replace the last successful video.

## 8. Background jobs

AI and video rendering take longer than ordinary API requests. The browser should not keep one HTTP request open until the video is finished.

1. Frontend submits a command.
2. Backend validates the user and input.
3. Backend creates a durable job record.
4. Backend returns a job ID.
5. A worker executes the job stages.
6. Each stage saves status and artifact references.
7. Frontend requests owner-protected job status.
8. When the user returns, the project reloads server state.

Exact queue and AWS worker services are implementation decisions.

### Job states

- Queued.
- Running.
- Cancel requested.
- Cancelled.
- Succeeded.
- Failed.

Track the current stage separately. Example: `Running` at `Rendering video`.

Reliability rules:
- One active generation/revision pipeline per project in V1.
- Repeated Generate clicks must not create duplicate jobs for one operation.
- Bounded retries with backoff for transient faults.
- Do not blindly retry invalid input, authorization failures, or provider policy rejections.
- Save completed stage artifacts when safe.
- Preserve the last successful video.
- Closing the browser does not cancel submitted server work.

## 9. Data architecture

MongoDB stores structured application state. Audio and video binaries belong in private AWS object storage.

### Main collections / records

| Record | Stores |
|---|---|
| Users | Auth reference, allowlist eligibility, timezone, voice preference |
| Projects | Owner, title, active draft, latest successful video |
| StoryboardVersions | Versioned input, narration, scenes, approval status |
| RevisionRequests | User request, target version, scene scope, resulting version |
| GenerationJobs | Job state/stage, input version, attempts, error category, operation key |
| Assets | Owner, project/version, object reference, type, dimensions, duration, checksum |
| VideoVersions | Storyboard, voice/model IDs, audio/timing/caption references, render and validation data |
| InstagramConnections | Owner, account identity, encrypted authorization, permissions, state |
| PublishIntents | Exact video, destination, caption, scheduled time/timezone, provider IDs, state |
| OperationEvents | Entity, timestamp, action, actor, correlation ID, safe diagnostics |

### Relationships

```text
User
 ├── Projects
 │    ├── StoryboardVersions
 │    ├── RevisionRequests
 │    ├── GenerationJobs
 │    ├── VideoVersions ── Assets
 │    └── PublishIntents ── InstagramConnection
 └── InstagramConnection
```

This is a logical relationship view. MongoDB may embed small bounded values or reference independently versioned records. The implementation schema must preserve ownership and versioning.

### Consistency rules

- Every project and child record is scoped to its owner.
- Every generation job references one exact storyboard version.
- Approved storyboards and approved/published video versions are immutable.
- A schedule pins one exact video, caption, and Instagram destination.
- Project edits do not silently change schedules.
- Asset cleanup must not remove media used by active jobs or schedules.
- Use unique operation keys for generation/publishing deduplication.
- Use atomic state transitions for worker claims and schedule cancellation races.

### Media storage

Private AWS object storage contains narration audio, STT/alignment artifacts where retained, caption/timeline artifacts, preview/final MP4, and thumbnails.

MongoDB stores references and metadata. Backend checks ownership before issuing short-lived media URLs. Object keys are not authorization.

## 10. API capability design

Exact route names can be chosen during implementation. Required capabilities:

| API area | Capability | Expected behavior |
|---|---|---|
| Auth | Sign in / sign out / session | Better Auth session and allowlist |
| Projects | List / create / read / update / delete | Owner-only, paginated, version-aware |
| Ideas | Brainstorm / create storyboard | Validate input, persist conversation, return operation state |
| Storyboard | Read / revise / approve | Versioned data and exact version approval |
| Voice | List / preview / select | Only configured male/female presets |
| Generation | Start / cancel / status | Durable job ID, deduplication, owner-only polling |
| Video | Preview / approve / download | Validated output and authorized media access |
| Instagram | Connect / callback / disconnect | Session-bound OAuth and encrypted user connection |
| Publishing | Post now | Pin approved asset, account, and caption |
| Scheduling | Schedule / reschedule / cancel | Explicit timezone and atomic transitions |
| Workflow callbacks | Update job result | Authenticate callback and reconcile job identity/state |

API rules:
- Derive owner from authenticated session, never client-supplied owner ID.
- Validate request bodies and structured AI output.
- Return durable job IDs for long-running work.
- Keep provider credentials out of browser code.
- Protect job status, preview, download, and callbacks.
- Use operation/idempotency keys for side-effecting operations.

## 11. Instagram architecture

### Connection flow

1. User clicks Connect Instagram.
2. Backend creates session-bound authorization state.
3. Browser redirects to Meta authorization.
4. Meta returns to the configured callback.
5. Backend validates state and initiating user.
6. Backend completes the selected Meta authorization flow.
7. Backend stores encrypted authorization and account identity.
8. UI shows connected account.

Aivelo must never ask the user to type their Instagram password into the app.

### Post now

1. Creator selects an approved video.
2. UI shows destination, exact video version, and caption.
3. Creator clicks Post now.
4. Backend saves an immutable publish intent.
5. Worker prepares media and submits to Meta.
6. Backend records provider IDs and checks the result.
7. UI shows Published only after confirmed success.

If a request times out after submission, mark Outcome unknown and reconcile with Meta before retrying.

### Scheduling

Store owner, approved video version, Instagram destination, caption, UTC execution time, original timezone, status, and provider references.

Rules:
- Reject past times.
- Use saved timezone, then browser timezone, then Asia/Kolkata fallback.
- Editing a project does not change an existing scheduled payload.
- Handle scheduler/cancellation races atomically.
- If authorization expires, pause and request reconnection.
- After the defined late-recovery window, require user action rather than unexpectedly posting late.
- Reconcile uncertain submissions before retrying.

## 12. Security and privacy

Each user has a private workspace and individual Instagram authorization.

- Authenticate protected operations.
- Scope every query to the authenticated owner.
- Apply ownership checks to projects, revisions, media, downloads, jobs, and publishing.
- Background jobs derive owner from persisted records.
- Clear or isolate cached data when switching users.
- Do not reveal another user's project, asset, status, or Instagram identity.
- Keep Gemini, Deepgram, Meta, database, AWS, and encryption secrets server-side.
- Encrypt stored Meta authorization credentials.
- Never log raw tokens or authorization headers.
- Treat user notes and AI output as untrusted.
- Validate scene schemas and supported component types.
- Never execute model-generated code.
- Restrict render-worker file and network access.

## 13. Failure handling

| Failure | Expected behavior |
|---|---|
| Gemini invalid storyboard | Validate, attempt bounded repair, then show recoverable error |
| Deepgram TTS failure | Retry transient faults; preserve approved storyboard |
| STT timestamps missing/inconsistent | Retry or use tested alignment fallback; block invalid export |
| Render worker crash | Resume/retry from saved stage state when safe |
| Output validation fails | Keep previous valid video and show reason |
| Browser closes | Background work continues |
| User edits during generation | Save a separate draft; do not mutate running input |
| Instagram authorization expires | Pause delivery and request reconnection |
| Meta publish result uncertain | Reconcile before retry to avoid duplicates |
| Schedule cancellation races with publish | Atomic state transition decides outcome |
| Media missing | Regenerate a new version from saved project data and require review |

V1 has no dedicated backup/restore or disaster-recovery system. Missing/corrupt media can be regenerated from saved project data as a new version that must be reviewed.

## 14. Deployment and runtime

Logical runtime components:
- React application.
- Node.js API.
- MongoDB.
- Background job execution.
- Remotion rendering compute.
- Private AWS media storage.
- Scheduled publishing execution.
- Gemini, Deepgram, and Meta integrations.

**Local development:** React and Node.js locally, development MongoDB, same provider contracts, local Remotion rendering, and local server-side secrets.

**Hosted environment:** AWS-hosted app/API, independent background workers, Remotion on suitable AWS compute, private media storage, and GitHub Actions for tests/deployment.

The exact AWS topology must be selected after prototype benchmarks and documented before infrastructure implementation.

## 15. Operations and observability

V1 needs lightweight operational visibility, not a full analytics product.

Record project/version IDs, job/correlation IDs, stage and duration, provider/render failure category, retry count, final outcome, publish state, and external provider IDs.

Do not log API keys, tokens, full authorization headers, or full user notes/prompts by default.

User-facing states include Draft, Generating, Ready, Scheduled, Published, Failed, and Needs attention. Internal logs provide deeper diagnostics without exposing other users' projects.

## 16. Performance and scaling

V1 is internal. Start with a modular backend and controlled worker concurrency.

- Keep AI and rendering outside ordinary HTTP request handlers.
- Limit active generation jobs per project.
- Configure concurrency based on provider limits and render capacity.
- Use stage timeouts and bounded retries.
- Reuse artifacts when a revision does not invalidate them.
- Store large media in object storage, not MongoDB documents.
- Add indexes for owner-scoped project lists, job lookup, and due schedules.
- Measure median and p95 generation/render times before making performance promises.

Do not introduce microservices or complex event infrastructure without a measured need.

## 17. UI/UX handoff checklist

| Screen | States to design |
|---|---|
| Sign-in | Default, invalid credentials, session expired |
| Dashboard | Empty, projects, filters, needs attention |
| Idea | Empty, typing, validation error, brainstorm results, voice preview |
| Storyboard | Loading, review ready, editing, saving, save failed, approved |
| Generation | Queued, each stage, retryable failure, cancelled |
| Video preview | Loading, ready, playback, revision requested, approved |
| Publish | Disconnected, connecting, connected, ineligible, caption editing |
| Schedule | Date/time entry, timezone, scheduled, rescheduled, cancelled |
| Publish status | Publishing, published, failed, outcome unknown, needs attention |
| Settings | Voice preference, timezone, account/session, Instagram connection |

Shared design principles:
- Four-step progress indicator.
- One clear primary action per step.
- Accurate autosave and job status.
- Clear error messages and next actions.
- Desktop-first authoring; mobile-friendly review/download.
- High-contrast captions and readable diagrams.
- No billing, brand editor, analytics dashboard, or team workspace.

## 18. Implementation sequence

### Phase 0 — Prove the pipeline
Create three representative explainers with Gemini, Deepgram, and Remotion. Test a process, comparison, and abstract concept. Validate both voice presets, STT word timing, captions, motion cues, duration, render time, and scene revision.

**Exit:** useful synchronized 60–90-second videos can be produced reliably.

### Phase 1 — Idea to export
Build authentication, private workspaces, dashboard, idea/storyboard/preview flows, project/version storage, autosave, background jobs, provider adapters, media storage, validation, download, and recovery.

**Exit:** approved internal users can reliably create, revise, preview, and download.

### Phase 2 — Instagram delivery
Configure Meta access, per-user connection, Post now, scheduling, rescheduling, cancellation, reconciliation, and authorization expiry.

**Exit:** publishing and scheduling pass tests with eligible accounts and required access.

### Phase 3 — Internal V1 verification
Test representative topics, user isolation, media authorization, retries, cancellation, worker restart, duplicate prevention, timezone cases, and founder/team workflows.

**Exit:** PRD acceptance criteria pass.

## 19. Decisions and open items

### Already decided by PRD
- Internal V1 for approved users.
- Private workspace and individual Instagram connection per user.
- React, Node.js, MongoDB, Better Auth, AWS, GitHub Actions.
- Gemini for planning/storyboard.
- Deepgram TTS for narration and STT for word-level timing.
- Remotion for rendering.
- English, Indian English male/female presets.
- Vertical 1080 × 1920, 30 fps initially, 60–90 seconds.
- Creator approval before generation and publishing.
- Instagram is the only V1 publishing platform.

### Open until technical validation
- Exact AWS services and topology.
- Queue and scheduler implementation.
- Exact Gemini and Deepgram model/voice IDs.
- Remotion worker sizing and concurrency.
- Operational limits and retention settings.
- Final API route names and detailed MongoDB schema.

These are implementation decisions, not reasons to reopen the product scope.

## 20. Glossary

| Term | Simple meaning |
|---|---|
| PRD | What the product must do and why |
| System design | How the technical parts fit together |
| Frontend | Screens users interact with |
| Backend | Server-side logic and APIs |
| API | Contract for communication between systems |
| Adapter | Backend wrapper around an external provider |
| TTS | Text-to-Speech: written narration becomes audio |
| STT | Speech-to-Text: audio is transcribed into words |
| Word timestamp | When a spoken word starts and ends |
| Storyboard | Approved plan for scenes, narration, and visuals |
| Timeline | Timing plan for audio, captions, scenes, and animation |
| Render | Create the final video file |
| Background job | Server work that continues after the browser request ends |
| Idempotency | Repeating a request safely without duplicate work/posts |
| OAuth | Authorization flow for connecting an external account |
| Immutable version | Saved version that cannot be silently changed |
| Object storage | Storage for large files such as audio and video |
| Reconciliation | Checking an external system after an uncertain request |

## Review checklist

- [ ] Four-step workflow is correct.
- [ ] Dashboard and project navigation are sufficient for V1.
- [ ] Storyboard and video approval points are clear.
- [ ] Deepgram TTS followed by STT timing is understood.
- [ ] Background jobs and progress stages are clear.
- [ ] MongoDB and AWS media-storage responsibilities are clear.
- [ ] Instagram connection, publishing, and scheduling are correct.
- [ ] Private user isolation and security are sufficient.
- [ ] No out-of-scope features have been added.
- [ ] AWS implementation decisions remain open until benchmarked.

**Status:** Draft for review. UI/UX screen design should begin after the product owner reviews and approves this system design.
