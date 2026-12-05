# API Development Guide

- Base path: `/api/v1`
- Initial endpoint: `GET /api/v1/health`
- Conventions: REST, JSON, camelCase fields, ISO 8601 UTC timestamps, `x-request-id` header on every response.
- Security: Helmet, CORS restricted to `WEB_ORIGIN`, Zod boundary validation, centralized error handler that omits stack traces in production.
- Ownership: All private resources must resolve `ownerId` from the server-side Better Auth session, never from client input.
