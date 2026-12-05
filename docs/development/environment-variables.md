# Environment Variables

Each application defines its own `.env.example`:

- `apps/web/.env.example`: Browser-safe variables only (`PARCEL_API_URL`).
- `apps/api/.env.example`: Server, MongoDB, Better Auth, AI provider, and AWS S3 variables.
- `apps/worker/.env.example`: MongoDB, AI provider, and AWS S3 variables.
- `apps/renderer/.env.example`: Optional Remotion settings.

Never commit `.env` files or expose server secrets in `apps/web`.
