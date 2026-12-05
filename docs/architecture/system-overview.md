# System Overview

Aivelo transforms an educational idea or topic into a 9:16 (1080x1920, 30 FPS) MP4 explainer video.

## Applications

- `apps/web`: React + TypeScript + Parcel + Tailwind CSS studio UI. Communicates with `apps/api` via `/api/v1` using Axios and TanStack Query.
- `apps/api`: Node.js + Express + TypeScript modular monolith. Handles Better Auth session boundaries, validation, MongoDB persistence, and background job dispatch.
- `apps/worker`: Independent background process for AI brainstorming, storyboard generation, Deepgram TTS/STT, timeline construction, Remotion rendering, and output validation.
- `apps/renderer`: Remotion application containing compositions, captions, transitions, and 8 visual motion-graphics patterns.

## Data & Job Flow

1. User interacts with `apps/web`, which sends authenticated requests to `apps/api`.
2. `apps/api` validates input, enforces owner-scoping from the Better Auth session, persists metadata in MongoDB, and dispatches async work via the `JobDispatcher` abstraction.
3. `apps/worker` consumes jobs via `JobConsumer`, invokes AI/media providers, and triggers `apps/renderer` to produce MP4 outputs stored in private object storage.
