# Architecture Decisions

## Established Foundations

- **Monorepo**: `pnpm` workspaces for strict dependency boundaries and fast local linking.
- **Frontend Bundler**: Parcel 2 (no Vite) with Tailwind CSS and strict TypeScript.
- **Backend Architecture**: Modular monolith in Express (`/api/v1`).
- **Authentication Boundary**: Better Auth owns authentication, sessions, and cookies.
- **Media Storage**: Large binaries (audio/video) are stored in private object storage, never in MongoDB.

## Open Decisions (Pending Validation)

- **Durable Queue Technology**: No queue backend (e.g., Redis/BullMQ, SQS) is selected yet; `JobDispatcher` and `JobConsumer` are kept replaceable.
- **AWS Infrastructure Topology**: Final compute, bucket policies, and CDN/signed-URL details remain open.
- **Provider Model & Voice IDs**: Final Gemini model IDs and curated Indian English Deepgram voice IDs are not hardcoded yet.
- **Better Auth MongoDB Schema**: To be verified against the installed `better-auth` MongoDB adapter before creating auth collections.
