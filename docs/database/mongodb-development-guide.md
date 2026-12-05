# MongoDB Development Guide

- Connection management lives in `apps/api/src/database/connection.ts`.
- Planned collections include Better Auth-managed collections, `projects`, `conversations`, `conversationMessages`, `operations`, `storyboardVersions`, `generationJobs`, `assets`, `videoVersions`, `instagramConnections`, `publishIntents`, `schedules`, `idempotencyRecords`, and `operationEvents`.
- Approved `storyboardVersions` and `videoVersions` must remain immutable.
- Never store video/audio binaries or permanent public media URLs in MongoDB.
