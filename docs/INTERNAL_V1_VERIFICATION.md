# Aivelo — Internal V1 Verification & Release Sign-Off

> **Date:** 2026-12-29  
> **Scope:** Feature 18 — Internal V1 Verification & Release Sign-Off (Phase 3)  
> **Release target:** Internal V1 (Founder & approved team members only)  
> **Status:** **Conditional Pass — Automated Verification Complete** (manual/live release gates listed below)

---

## 1. Automated Test Suite Results

Full monorepo test run (`pnpm --filter <pkg> test`) executed on 2026-12-29:

| Package | Test Files | Tests | Result |
| --- | :---: | :---: | --- |
| `@aivelo/shared` | 1 / 1 | 2 / 2 | ✅ Passed |
| `@aivelo/renderer` | 3 / 3 | 11 / 11 | ✅ Passed |
| `@aivelo/worker` | 6 / 6 | 34 / 34 | ✅ Passed |
| `@aivelo/api` | 12 / 12 | 97 / 97 | ✅ Passed *(re-verified +1 race test = 98 after audit fix)* |
| `@aivelo/web` | 17 / 17 | 91 / 91 | ✅ Passed |
| **Total** | **39 / 39** | **235 / 235** | **✅ All Passed** |

- **ESLint (`pnpm lint`):** ✅ Passed (`0` errors, `0` warnings)
- **API / Worker / Renderer / Shared / Logger typecheck:** ✅ Passed
- **Web typecheck (`apps/web`) & Parcel build:** ⚠️ Run in CI / local host outside sandbox (this sandbox timed out on `apps/web` `tsc` under heavy I/O contention and blocks `@swc/core` native cache creation)

---

## 2. Two-User Isolation & Negative Authorization Matrix

Every protected resource enforces session auth (`401`) and owner isolation (`404 RESOURCE_NOT_FOUND` on cross-user access):

| Resource | Suite | Verified Controls |
| --- | --- | --- |
| Auth & `/api/v1/me` | `auth.test.ts` (`11/11`) | Missing/expired/signed-out sessions rejected, allowlist enforced even after revocation, `disableSignUp: true`, `cookieCache: false`, rate limiting, `Secure` cookie in prod, trusted Origin/CORS |
| Preferences & Voice Previews | `contracts-and-preferences.test.ts` (`6/6`), `deepgram-preview.test.ts` (`13/13`) | Validated preset IDs & IANA timezones, zero provider voice ID leakage, authenticated streaming |
| Projects & Idea Drafts | `projects.test.ts` (`11/11`) | Unauth `401`, cross-user `404`, `.strict()` blocks `ownerId` spoofing, soft-delete `404`, optimistic `409` |
| Brainstorming & Operations | `brainstorming.test.ts` | Owner isolation on conversations & operations, prompt-injection escaping |
| Storyboards | `storyboards.test.ts` (`8/8`) | Cross-user `404`, immutable `APPROVED` versions, stale revision `409`, `Idempotency-Key` payload mismatch `409`, soft-delete discard |
| Generation Jobs | `generation.test.ts` | Cross-user `404` on GET/cancel/retry/list, cooperative cancel, stale lease reclaim, max-attempt reaper, soft-deleted project `404` on retry |
| Videos & Assets | `videos.test.ts` (`3/3`) | Cross-user `404` on videos/detail/download/asset access, cancelled-job registration blocked, unvalidated video approval blocked, idempotent asset retry |
| Instagram OAuth | `instagram.test.ts` (`6/6`) | Unauth `401`, session-bound OAuth state prevents cross-user replay, spoofed `X-Forwarded-Host` rejected without opt-in, fails closed on missing `account_type`/scopes/exchange failure |
| Immediate Publishing | `publishing.test.ts` (`2/2`) | Cross-user `404`, duplicate active/`OUTCOME_UNKNOWN` blocked (`409`), immutable `OUTCOME_UNKNOWN`, dispatch rollback, `media-url` auth/ObjectId/S3 validation |
| Scheduling | `scheduling.test.ts` (`12/12`) | Cross-user `404` on `GET`/`PATCH`/`DELETE /schedules/:id` and `GET /projects/:id/schedules`, atomic cancel-vs-claim race (exactly 1 winner), pre-claim only `PATCH`/`DELETE`, `POST /publish-intents` cross-checked against blocking schedules |

---

## 3. Security & Secret-Leak Audit

| Check | Result | Notes |
| --- | --- | --- |
| Tracked `.env`, `.pem`, `.key`, `.p12`, `credentials.json` | ✅ Clean | `0` tracked secret files in `git ls-files` |
| Hardcoded API/AWS/Meta/MongoDB credentials in `apps/`, `packages/` | ✅ Clean | `0` matches |
| Dangerous DOM/code execution (`dangerouslySetInnerHTML`, `innerHTML`, `eval`, `new Function`, `disableSignUp: false`, `rejectUnauthorized: false`) | ✅ Clean | `0` matches |
| `TOKEN_ENCRYPTION_KEY` fail-closed in prod | ✅ Verified | `token-crypto.ts:25` and `publish-processor.ts:26` throw in production |
| `WORKER_SERVICE_SECRET` fail-closed in prod | ✅ Verified | `worker/src/index.ts:21`, `publishing.routes.ts:75`, `scheduling.routes.ts:76` |
| Media signing secret fail-closed in prod | ✅ Fixed in Feature 18 | `storage.adapter.ts` `getSigningSecret()` previously fell back to a dev literal in prod; now throws in `NODE_ENV=production` when neither `WORKER_SERVICE_SECRET` nor `BETTER_AUTH_SECRET` is set |
| Signed URL expiry | ✅ Verified | `300s` inline preview, `120s` attachment download, `900s` worker Instagram fetch (`storage.adapter.ts`, `publishing.routes.ts`, `scheduling.routes.ts`) |
| `local_dev` storage blocked in prod | ✅ Verified | `createDefaultStorageAdapter()` rejects non-S3 fallback in `NODE_ENV=production` |
| Gemini prompt-injection delimiters | ✅ Verified | `escapeTagDelimiter()` + explicit untrusted-data instructions around `<user_interest>`, `<audience_context>`, `<topic>`, `<notes>`, `<revision_request>` |
| **Idle session timeout default** | ⚠️ Pre-deploy config item | `apps/web/src/lib/env.ts` defaults `PARCEL_IDLE_TIMEOUT_SECONDS` to `1800` (30 min for dev). **Set `PARCEL_IDLE_TIMEOUT_SECONDS=60` in production environment before deploy.** |
| **Env key casing** | ⚠️ Pre-deploy cleanup | Standardize `Deepgram_API_KEY` → `DEEPGRAM_API_KEY` in production secret manager |
| **Untracked scratch file** | ⚠️ Repo hygiene | Remove or ignore untracked `mermaid-diagram.svg` at repo root before release tag |

---

## 4. Worker Resilience, Reconciliation & Scheduling Checks

- **Worker restart, lease reclaim, retry, cancel & immutability:** Covered by `generation.test.ts`, `feature11.test.ts` (`8/8`), `feature12.test.ts` (`10/10`), `artifact-uploader.test.ts` (`3/3`), and `storyboards.test.ts` (`8/8`).
- **Publishing reconciliation & `OUTCOME_UNKNOWN` protection:** Covered by `publish-processor.test.ts` (`4/4`) and `publishing.test.ts` (`2/2`) — includes HTTP 400 code `190` → `REAUTHORIZATION_REQUIRED`, `OUTCOME_UNKNOWN` lock with zero blind retries, and `media_publish` timeout safety.
- **Scheduling timezone/DST & atomic cancel-vs-claim:** Covered by `ScheduleModal.test.tsx` (`4/4`, EDT `-04:00`, EST `-05:00`, IST `+05:30`, round-trip), `scheduling.test.ts` (`12/12`, concurrent `Promise.all` cancel-vs-claim race), `schedule-processor.test.ts` (`6/6`, 15-min missed window, pause-on-expiry, `PUBLIC_MEDIA_URL_REQUIRED`, reconnect recovery), `PublishedPage.test.tsx` (`3/3`), `ScheduledPage.test.tsx` (`4/4`), and `PublishPage.test.tsx` (`6/6`).

---

## 5. Remaining Manual / Live Release Gates (Founder Sign-Off Required)

These items cannot be completed by automated tests inside this environment and must be signed off manually before declaring Internal V1 live:

1. **Feature 14 — CI/CD, AWS Benchmarking & Phase 1 Deployment:** Provision production AWS compute/S3/secrets, run GitHub Actions CI green on `main`, benchmark Remotion 1080p render latency & RAM, and confirm background jobs survive browser closure.
2. **20+ Representative Topic Evaluation:** Run 20+ real educational topics across both Indian English voice presets (`flux-naveen-en`, `flux-meena-en`) and record:
   - Usable in ≤ 2 revisions (target ≥ 80%)
   - Generation success rate (target ≥ 95%)
   - Median hands-on time (target ≤ 10 min)
   - Duration inside 60–90s window
3. **Live Meta / Instagram Production Check:** Confirm Meta App permissions, OAuth callback URL, immediate Reel publish, scheduled Reel publish (including cross-timezone / DST check), and **Published & Instagram Activity** (`/instagram`) display.
4. **Accessibility & Mobile QA + Local Web Build:** Verify keyboard navigation, focus traps, screen-reader labels, and mobile viewport (`375px`) across Sign-In → Create → Idea → Storyboard → Generation → Preview → Publish → Scheduled → Published → Settings. Run `pnpm --filter @aivelo/web typecheck` and `pnpm --filter @aivelo/web build` on a host with SWC cache access.
5. **Production Env Checklist:** Set `PARCEL_IDLE_TIMEOUT_SECONDS=60`, `DEEPGRAM_API_KEY`, `TOKEN_ENCRYPTION_KEY`, `WORKER_SERVICE_SECRET`, `AIVELO_ALLOWED_EMAILS`, and `NODE_ENV=production`.
6. **Optional Editing Follow-Up:** Confirm whether Internal V1 needs re-opening a published project's Idea/Storyboard to generate a revised v2 Reel *(Meta's Graph API does not support editing a live Reel's caption after publication).*

---

## Sign-Off

- **Automated Verification & Security Audit:** ✅ Completed (2026-12-29)
- **Founder / Team Live V1 Sign-Off:** ⬜ Pending manual gates above
