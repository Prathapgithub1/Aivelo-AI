# Aivelo Authentication & Access Control

> **Phase 1 baseline:** Internal-only access using **Better Auth `1.7.29`**, email/password credentials, server-managed cookie sessions, MongoDB Atlas persistence (`aivelo` database), and a server-side approved-email allowlist.  
> **No public registration, no custom JWT system, no shared logins, and no team/organization roles.**

---

## 1. Architecture Overview

- **Backend authority:** `apps/api/src/config/auth.ts` configures Better Auth with `mongodbAdapter(db, { client })` reusing the existing MongoDB Atlas connection from `apps/api/src/config/database.ts`.
- **Express mounting:** `toNodeHandler(auth)` is mounted at `/api/auth/*` **before** `express.json()` in `apps/api/src/app.ts` so Better Auth receives the raw request stream.
- **Origin guard:** Any browser request carrying an `Origin` header on `/api/auth/*` that is not in `WEB_ORIGIN` is rejected with `403 FORBIDDEN` before reaching Better Auth.
- **Protected route middleware:** `apps/api/src/middleware/require-auth.ts` verifies the session via `auth.api.getSession({ headers: fromNodeHeaders(req.headers) })`, verifies expiration, re-checks `AIVELO_ALLOWED_EMAILS`, and attaches trusted `req.authUser` and `req.authSession`.
- **Frontend client:** `apps/web/src/features/auth/services/auth-client.ts` uses `createAuthClient` from `better-auth/react` with `credentials: 'include'`.

```mermaid
sequenceDiagram
  participant U as Creator Browser
  participant FE as React (apps/web)
  participant API as Express (apps/api)
  participant BA as Better Auth (/api/auth/*)
  participant DB as MongoDB Atlas (aivelo)

  U->>FE: Enter Work email & Password
  FE->>BA: POST /api/auth/sign-in/email (credentials: include)
  BA->>BA: Verify Origin + rate limit
  BA->>DB: Lookup user & credential account
  BA->>BA: Verify password hash
  BA->>BA: databaseHooks.session.create.before (allowlist check)
  BA->>DB: Insert session record
  BA-->>FE: 200 OK + Set-Cookie (HttpOnly, SameSite=Lax, Secure in prod)
  FE->>API: GET /api/v1/me (cookie sent automatically)
  API->>BA: auth.api.getSession(headers)
  BA->>DB: Validate active session
  API->>API: Re-check AIVELO_ALLOWED_EMAILS
  API-->>FE: 200 OK { data: { id, email, name, preferences }, meta: { requestId } }
```

---

## 2. Better Auth Configuration & MongoDB Persistence

### Adapter
```ts
mongodbAdapter(options.db, {
  client: options.client,
  usePlural: false,
  transaction: options.transaction ?? Boolean(options.client),
})
```
Better Auth owns persistence in the existing `aivelo` MongoDB database. Do **not** create separate password/session collections or manual JWT tokens.

### Collections Managed by Better Auth
Observed directly from `@better-auth/mongo-adapter@1.7.29`:
- `user` (index: `user_email_uidx` on `email`) — extended via `user.additionalFields` with:
  - `defaultVoicePresetId` (`string | null`, default `null`, `input: false`)
  - `timezone` (`string`, default `'Asia/Kolkata'`, `input: false`)
- `session` (indexes: `session_token_uidx` on `token`, `session_userId_idx` on `userId`)
- `account` (index: `account_userId_idx` on `userId`)
- `verification` (index: `verification_identifier_idx` on `identifier`)

> **Preferences design decision:** Per `Aivelo_MongoDB_Database_Design_v1.0.docx` Section 6.1, user preferences (`defaultVoicePresetId`, `timezone`) are stored directly as Better Auth `user.additionalFields` rather than introducing a duplicate `userProfiles` collection.

---

## 3. Endpoints

### Better Auth-Managed Endpoints (`/api/auth/*`)
Exposed by `better-auth@1.7.29` with `emailAndPassword: { enabled: true, disableSignUp: true }`:
- `POST /api/auth/sign-in/email` — Sign in with email and password (rate limited: 10 req / 60s).
- `POST /api/auth/sign-out` — Revoke current session and clear session cookie.
- `GET /api/auth/get-session` — Return active session and safe user info (or `null`).
- `POST /api/auth/sign-up/email` — **Disabled** (`disableSignUp: true`); no public signup is available.

### Application Endpoints (`/api/v1/*`)
- `GET /api/v1/health` — Public liveness/readiness check.
- `GET /api/v1/me` — Protected current user endpoint returning:
  ```json
  {
    "data": {
      "id": "<better-auth-user-id>",
      "email": "creator@example.com",
      "name": "Creator",
      "preferences": {
        "defaultVoicePresetId": null,
        "timezone": "Asia/Kolkata"
      }
    },
    "meta": {
      "requestId": "<x-request-id>"
    }
  }
  ```

---

## 4. Approved-Email Allowlist & Public Signup Lock

- Configured via server-only env var `AIVELO_ALLOWED_EMAILS` (comma-separated, e.g., `creator@example.com,team@example.com`).
- Email normalization (`trim().toLowerCase()`) is applied before every comparison.
- **Fail-closed:** if `AIVELO_ALLOWED_EMAILS` is empty, access is denied for everyone.
- Enforced at **four** layers:
  1. `emailAndPassword.disableSignUp: true` disables public signup.
  2. `databaseHooks.user.create.before` & `databaseHooks.user.update.before` block creating or changing users to unapproved emails.
  3. `databaseHooks.session.create.before` blocks sign-in for unapproved emails.
  4. `requireAuth` re-checks `AIVELO_ALLOWED_EMAILS` on every protected `/api/v1/*` request (so revoking an email blocks access immediately).
- The allowlist is **never** returned to the browser or exposed via an admin API.

---

## 5. Controlled Internal User Provisioning

Public registration is disabled. To provision an approved internal user:

1. Ensure the user's email is listed in `AIVELO_ALLOWED_EMAILS` in your server `.env`.
2. Ensure `BETTER_AUTH_SECRET` (≥ 32 chars) and `MONGODB_URI` are set in `.env`.
3. Run the provisioning script (pass the password via environment variable so it isn't stored in CLI args):
   ```powershell
   $env:PROVISION_USER_PASSWORD = '<strong-password>'
   pnpm --filter @aivelo/api exec tsx src/scripts/provision-user.ts --email creator@example.com --name "Creator"
   Remove-Item Env:PROVISION_USER_PASSWORD
   ```
4. The script validates the allowlist, hashes the password via Better Auth's `ctx.password.hash()`, creates the user with `ctx.internalAdapter.createUser(..., { method: 'admin' })`, and links the credential account with `ctx.internalAdapter.linkAccount(...)`.

---

## 6. Session Lifecycle & Cookie Configuration

| Setting | Value | Rationale |
|---|---|---|
| `session.expiresIn` | `7 days` (`604800s`) | Matches internal studio convenience |
| `session.updateAge` | `24 hours` (`86400s`) | Sliding refresh for active creators |
| `session.cookieCache.enabled` | `false` | Sign-out and allowlist revocations apply immediately |
| `httpOnly` | `true` | Blocks JS access (`document.cookie`) |
| `sameSite` | `'lax'` | Protects cookie-authenticated state changes |
| `secure` | `true` in `production`, `false` in local HTTP dev | Safe for production HTTPS without breaking `http://localhost` |
| `path` | `'/'` | Sent to both `/api/auth/*` and `/api/v1/*` |
| `trustedOrigins` | `WEB_ORIGIN` list + `BETTER_AUTH_URL` | Validates Origin for CSRF protection |
| `CORS` | `origin` allowlist + `credentials: true` | Only trusted frontends can make credentialed requests |
| `rateLimit` | 30 req/60s general; 10 req/60s on `/sign-in/email` | Mitigates credential-stuffing/brute force (disabled only in unit tests unless opted in) |

**Sign-out behavior:** Calls `authClient.signOut()` (revokes DB session + clears cookie), clears TanStack Query cache (`queryClient.clear()`), and redirects to `/sign-in`. **Signing out never cancels submitted server-side background jobs.**

---

## 7. Environment Variables

| Variable | Required | Example / Notes |
|---|---|---|
| `MONGODB_URI` | Yes | Existing MongoDB Atlas connection string (`aivelo` DB) |
| `BETTER_AUTH_SECRET` | Yes (≥ 32 chars) | Generate via `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"` |
| `BETTER_AUTH_URL` | Yes in prod | Default `http://localhost:5000` in dev |
| `AIVELO_ALLOWED_EMAILS` | Yes in prod (fail-closed) | `creator@example.com,team@example.com` |
| `WEB_ORIGIN` | No (default `http://localhost:3000`) | Comma-separated allowed frontend origins |
| `PARCEL_API_URL` (web only) | No (default `http://localhost:5000/api/v1`) | Browser-safe API base URL |

---

## 8. Frontend Integration

- `apps/web/src/features/auth/services/auth-client.ts`: `createAuthClient({ baseURL, basePath: '/api/auth', fetchOptions: { credentials: 'include' } })`.
- `apps/web/src/features/auth/hooks/useSession.ts`: Wraps `authClient.useSession()` and `signOut()`.
- `apps/web/src/features/auth/components/SignInForm.tsx`: React Hook Form + Zod (`zod@3.24.2`), `Work email` input (no hardcoded personal address), password visibility toggle, loading spinner, safe error alerts.
- `apps/web/src/features/auth/pages/SignInPage.tsx`: Split-screen Aivelo studio sign-in screen; redirects authenticated users to `/` (or original requested route).
- `apps/web/src/components/auth/ProtectedRoute.tsx`: Shows loading state while verifying session (prevents flash of protected UI), redirects unauthenticated users to `/sign-in`.
- `apps/web/src/services/me.ts`: Typed `GET /api/v1/me` client helper.

> **Parcel 2 note:** Root `package.json` sets `"@parcel/resolver-default": { "packageExports": true }` so Parcel resolves `better-auth/react` package exports cleanly in the monorepo.

---

## 9. Testing & Troubleshooting

### Run Tests
```powershell
pnpm --filter @aivelo/api test
pnpm --filter @aivelo/web test
```

### Common Issues
- **`BETTER_AUTH_SECRET must be set and at least 32 characters long`:** Generate a secret (see Section 7) and add it to root `.env`.
- **`403 FORBIDDEN` on sign-in for a provisioned account:** Verify the email is included in `AIVELO_ALLOWED_EMAILS` (case-insensitive) and restart the API server.
- **`403 Origin is not allowed`:** Ensure the frontend origin (e.g. `http://localhost:3000`) is listed in `WEB_ORIGIN`.
- **No cookie sent from browser:** Confirm `apiClient` uses `withCredentials: true`, `authClient` uses `credentials: 'include'`, and `WEB_ORIGIN` matches the exact browser origin (no trailing slash mismatch).
- **Parcel cannot resolve `better-auth/react`:** Confirm root `package.json` keeps `"@parcel/resolver-default": { "packageExports": true }`.
