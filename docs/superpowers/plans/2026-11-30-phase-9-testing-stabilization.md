# Phase 9 Testing and Stabilization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Verify the SwifTalk MVP user journeys, automate browser-level regressions, and make the local Docker demo reproducible and transferable to the presentation computer.

**Architecture:** Extend the existing backend unit/integration coverage and add Playwright tests that exercise the real Next.js and NestJS applications through an isolated single-backend Compose stack. Run build, lint, unit tests, and the browser suite in GitHub Actions without including the optional Phase 8 multi-instance profile in MVP readiness. Keep demo-data export/import separate from test data; use a PostgreSQL custom-format dump and transfer the Phase 7 photo volume as a separate archive.

**Tech Stack:** NestJS 11, TypeScript, Jest, Next.js 16, React 19, Playwright, PostgreSQL 16, Redis 7, Docker Compose, GitHub Actions, Prisma.

**Spec:** `docs/SWIFTALK-MVP-ROADMAP.md`, sections “Границы MVP и уровни готовности”, “Фаза 9. Тестирование и стабилизация”, and the Phase 7 photo-volume transfer note. Depends on accepted phases 0–6. Phase 7 photo checks and transfer are included when Phase 7 is accepted; Phase 8 is an optional Research Extension and must not gate MVP Core/Extended acceptance.

## Global Constraints

- Before implementation, inspect the accepted code and diffs from phases 0–8, their test and Compose conventions, and the current branch/worktree. Reconcile paths and interfaces to the actual accepted implementation; preserve unrelated work and do not reimplement earlier phases.
- Treat this as verification and stabilization, not a feature phase. Do not add MVP features or refactor stable APIs merely to make tests convenient. Any behavior defect discovered must be fixed in the owning phase plan or recorded as a narrowly scoped blocker before changing its contract.
- Phase 9 must establish MVP Core and Extended readiness. Target MVP photo checks are included when Phase 7 is complete; photos and Phase 8 multi-instance research remain non-blocking for the basic single-instance demonstration.
- The normal demo remains local to one computer through Docker Compose. Bind frontend/backend test ports only to `127.0.0.1`; do not publish PostgreSQL or Redis. Do not create a LAN or internet deployment path.
- Playwright tests use only a dedicated `swiftalk_phase9_e2e_test` database, Redis logical DB 5, synthetic accounts, and an isolated test upload directory/volume. Never use the demo DB, demo Redis logical DB, demo `uploads_data` volume, or fixed personal data. Do not drop/reset databases or remove volumes as cleanup.
- Each Playwright run has a lowercase UUID `PHASE9_E2E_RUN_ID`. Synthetic account emails start with the exact prefix `p9e2e_${PHASE9_E2E_RUN_ID}_`; each account gets its own UUID, used in the email suffix and as the first 20 hex characters of its username identifier. Format usernames as `p9e2e_${accountUUID without hyphens, first 20 hex characters}_u${index}` so they stay within the registration limit of 32 characters. The guarded cleanup selects users only by the full run-specific email prefix, then removes only their test-owned rows and Presence keys after all browser contexts close.
- Backend E2E suites keep each phase's existing database-name guard and dedicated database contract. Do not point suites with different exact-name guards at one shared database; run them using their established phase Compose configurations.
- Tests create unique data and delete only rows/files/Redis keys they own. Browser tests close pages and sockets before cleanup. Use distinct test secrets and never commit secret values.
- CI runs on pushes and pull requests with read-only repository permissions, no deployment, and no Phase 8 requirement. Do not expose secrets, cookie values, passwords, message bodies, upload paths, or database URLs in logs.
- Demo transfer is optional for MVP feature acceptance. When performed, export a PostgreSQL `pg_dump -Fc` archive and, if Phase 7 is accepted, the photo volume separately; restore only into a new empty database and fresh target volume. Prisma migrations remain the schema history. Never use `pg_restore --clean`, drop a database, or overwrite existing demo data.
- Preserve the existing API response and Socket.IO contracts. Tests assert contracts already owned by phases 2–8 rather than inventing new ones.

## Review Focus

- A request has a missing/expired HttpOnly session or uses another account's context: authentication fails safely and no other account's data is visible; cover this auth/authorization boundary in Task 2.
- A user tries to open a chat they do not belong to or create a duplicate direct chat: access is denied and only one direct chat exists; cover the API/service contract in Task 2.
- A recipient is offline or has multiple tabs during message/read/presence updates: persisted history and unread/read state converge without duplicate messages; cover server integration and browser recovery in Tasks 2 and 3.
- A real-time connection drops and returns: the UI reconnects and repairs persisted state without automatically resending an uncertain message; cover the browser reconnect flow in Task 3.
- A chat image is invalid, oversized, missing, or requested by a non-member, or a user tries to change another account's avatar: reject safely and clean only run-owned files without touching the demo volume; cover upload contracts in Task 2 and browser/API behavior in Task 3–4.

---

## Prerequisites

- Phase 2 provides cookie-based HTTP authentication, CSRF protection, account settings, and user search.
- Phase 3 provides direct-chat creation and message history; phase 4 provides cookie-authenticated Socket.IO, persisted delivery, read markers, and reconnect history repair.
- Phase 4 provides the mockup-based auth/chat shell and basic own-profile modal; phase 5 provides Redis-backed Presence displayed in chat and profile surfaces; phase 6 provides typing, unread counts, notification preferences, display-name editing, Favorites, and the agreed UI behavior. Phase 7 provides chat-photo and avatar upload/read through the shared `uploads_data` volume; include those checks when Target MVP image support is in scope.
- Phase 8 may add an opt-in Redis Adapter profile. Phase 9's default CI and single-instance browser profile must continue to work without enabling that profile.
- The repository currently has separate frontend and backend npm projects, backend Jest scripts, and no root package manifest. Add commands to the existing package scripts; do not create a workspace/monorepo migration for this phase.

## Contracts

- Playwright config lives at `frontend/playwright.config.ts`; browser tests live under `frontend/e2e/`; config loads `.env.phase9-e2e` when present, then creates a per-run UUID, and `frontend/e2e/global-teardown.ts` invokes the Compose `phase9-e2e-cleanup` service. The frontend package exposes `npm run test:e2e` as `playwright test` and `npm run test:e2e:install` as `playwright install chromium`.
- Browser tests use the public local UI at `http://localhost:3000` and the app's configured HTTP API at `http://localhost:4000`. Test backend and frontend ports bind only to `127.0.0.1`; PostgreSQL and Redis remain Compose-internal.
- `docker-compose.phase9-e2e.yml` defines a dedicated single-instance test stack with `DATABASE_URL=postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@postgres:5432/swiftalk_phase9_e2e_test?schema=public`, Redis URL `redis://redis:6379/5`, and a test-only upload path/volume. It does not mount demo `uploads_data` or enable the Phase 8 proxy/adapter.
- The cleanup service requires `PHASE9_E2E_DATABASE_URL` naming exactly `swiftalk_phase9_e2e_test`, `REDIS_URL` path `/5`, and lowercase UUID `PHASE9_E2E_RUN_ID`; it validates all three before importing Prisma or connecting to Redis. Pass the run ID with `docker compose run -e` after Playwright generates it; do not require it during Compose config/startup.
- Playwright uses separate browser contexts for two users. Each context registers/logs in through the UI and retains its own browser-managed cookies; test code does not read, print, or copy the HttpOnly session value.
- The GitHub Actions workflow runs frontend/backend install, lint, build, unit tests, and the isolated Playwright suite. Database-backed phase suites run during local acceptance with their established phase-specific test database configurations; CI may add them only when each exact guard/database contract is preserved.
- The data-transfer runbook documents a PostgreSQL custom-format dump and restore into a new empty DB, Prisma migration catch-up after restore, and separate photo-volume archive transfer. No credentials or actual user data are included in the repository.

## File Map

- `frontend/package.json`, `frontend/package-lock.json`: Playwright dependency and repeatable browser-test commands.
- New `frontend/playwright.config.ts`, `frontend/e2e/*.spec.ts`: local UI configuration and two-context end-to-end scenarios.
- New `docker-compose.phase9-e2e.yml`: isolated PostgreSQL/Redis/backend/frontend browser-test stack and loopback-only ports.
- New `messenger-backend/scripts/cleanup-phase9-playwright.mjs` and `.test.mjs`, backend `cleanup:phase9-e2e` / `test:cleanup:phase9-e2e` scripts, and `phase9-e2e-cleanup` Compose service: exact-DB-guarded cleanup of only the current Playwright run's rows and Presence keys.
- Backend-owned `messenger-backend/src/**/*.spec.ts` and `messenger-backend/test/*.e2e-spec.ts`: close coverage gaps for phase-owned service, authorization, realtime, presence, unread, and attachment contracts.
- New `.github/workflows/ci.yml`: pull-request and push checks with no publish/deploy permissions.
- `messenger-backend/src/main.ts` and only the specific auth/realtime/upload lifecycle owners if needed: minimal safe lifecycle/error logging; never log secrets or user content.
- `messenger-backend/Dockerfile`: add an explicit `test` build target with the cleanup script and full test dependencies; keep the production runtime image unchanged.
- New `docs/research/phase-9-qa-matrix.md`: requirement-to-test mapping and observed acceptance results.
- New `docs/runbooks/demo-data-transfer.md`: verified custom-format DB and photo-volume transfer process for the presentation computer.
- `README.md`, `frontend/README.md`, `messenger-backend/README.md`, `docs/SWIFTALK-MVP-ROADMAP.md`: commands, CI/test instructions, safe demo transfer note, and high-level Phase 9 completion only.

## Tasks

### Task 1: Establish the Phase 9 acceptance matrix

**Files:**
- Create: `docs/research/phase-9-qa-matrix.md`
- Read: accepted phase plans 2–8 and the actual backend/frontend test files

**Interfaces:**
- Produces: a matrix mapping every Phase 9 roadmap check to an existing or planned test, command, and acceptance result.

- [ ] **Step 1: Inventory existing coverage** for registration/login and required email, app-shell navigation, own-profile modal, non-member access, duplicate direct chats, realtime delivery, read receipts, unread count, Presence heartbeat, multiple tabs, reconnect repair, typing, theme/notification settings, display-name editing, Unicode emoji, Favorites, chat-photo/avatar authorization and MIME/size limits, responsive layout, clean Compose startup, optional demo-data and image-volume transfer, CI checks, and safe logs. Use accepted phase contracts and current tests; do not infer new API behavior.
- [ ] **Step 2: Write the matrix** in `docs/research/phase-9-qa-matrix.md` with one row per Phase 9 roadmap check, its owning phase/test name or a clearly scoped gap, the command/profile or observed runbook procedure that verifies it, and pass/fail/deferred status. Mark Playwright-only browser behavior separately from backend integration behavior and mark optional transfer/Phase 7/Phase 8 checks explicitly.
- [ ] **Step 3: Confirm optional boundaries** in the matrix: Phase 8 multi-instance checks are a separate opt-in research result; Target MVP photo coverage is tracked but does not invalidate Core/Extended readiness if phase 7 is explicitly deferred.

### Task 2: Close backend contract coverage gaps

**Files:**
- Modify/test only the phase-owned files identified by Task 1, including `messenger-backend/src/**/*.spec.ts` or `messenger-backend/test/*.e2e-spec.ts`
- Use existing `docker-compose.phase*-test.yml` files for guarded database suites

**Interfaces:**
- Consumes: exact HTTP, Socket.IO, Redis Presence, and attachment contracts from accepted phases 2–8.
- Produces: regression tests for each uncovered backend requirement in the Task 1 matrix, without changing public response/event shapes.

- [ ] **Step 1: Add tests only for confirmed gaps** in the matrix. Where absent, add `rejects_missing_or_expired_http_session`, `rejects_missing_or_expired_socket_cookie`, `denies_non_member_chat_history_and_photo_access`, `creates_only_one_direct_chat_concurrently`, `repairs_unread_from_persisted_state`, `keeps_presence_until_final_socket_or_lease_expiry`, and `removes_staged_upload_after_rejected_image`; assert the owning phase's exact status/event/persistence contract and no test-owned residue after rejection.
- [ ] **Step 2: Run each required MVP database-backed suite from phases 2–6 with its existing guarded Compose command** and verify the guard accepts only that phase's dedicated database and Redis settings. Run Phase 7 attachment suites only when Phase 7 is accepted/in scope. Keep Phase 8 multi-instance suites optional and non-blocking. Do not consolidate guards or change their required database names in this task.
- [ ] **Step 3: Run focused backend unit tests, build, and non-mutating ESLint** with the exact commands in the owning phase plans; expected: all prior phase tests remain green and no output contains secrets, cookie contents, message bodies, or filesystem paths.
- [ ] **Step 4: Update the QA matrix** with the exact test names and observed results; unresolved failures are recorded with their owning phase and stop acceptance of the affected requirement.

### Task 3: Add Playwright coverage for real browser behavior

**Files:**
- Modify: `frontend/package.json`, `frontend/package-lock.json`
- Create: `frontend/playwright.config.ts`
- Create: `frontend/e2e/global-teardown.ts`, `frontend/e2e/messaging.spec.ts`, `frontend/e2e/reconnect.spec.ts`, `frontend/e2e/extended-features.spec.ts`
- Modify only if required: existing frontend components and their owning backend tests

**Interfaces:**
- Produces: `npm run test:e2e` to run the Chromium browser suite against the dedicated Phase 9 Compose stack; browser contexts use app-managed cookies and do not expose HttpOnly credentials to test code.

- [ ] **Step 1: Add Playwright** as a pinned frontend dev dependency and define `test:e2e` as `playwright test` and `test:e2e:install` as `playwright install chromium`. Configure one Chromium project, `baseURL=http://localhost:3000`, deterministic timeouts, `trace: 'retain-on-failure'`, and no automatic test retries that could hide flaky realtime behavior. At config load, load `../.env.phase9-e2e` when present using Node 22 `process.loadEnvFile` (ignore only `ENOENT` in CI), then create lowercase UUID `PHASE9_E2E_RUN_ID=crypto.randomUUID()` before Playwright starts workers; configure `global-teardown.ts` as the teardown hook. Keep traces local: they may contain authenticated request metadata and must not be uploaded as CI artifacts.
- [ ] **Step 2: Add the two-user messaging scenario** named `registers_searches_and_exchanges_persisted_realtime_message`: create a fresh account UUID for each synthetic account in separate browser contexts. Set email to `p9e2e_${PHASE9_E2E_RUN_ID}_${accountUUID}@example.test`; set username to `p9e2e_${accountUUID.replaceAll('-', '').slice(0, 20)}_u${index}` (at most 32 characters). Search by username, open the matching profile and initiate one direct chat, send a Unicode message, verify the recipient receives exactly one copy without refresh, then reload history and verify the same single persisted message, timestamp, and author. Use a new account UUID for every account across all scenarios so parallel Playwright workers cannot collide.
- [ ] **Step 3: Add the read/unread and multi-tab scenario** named `repairs_unread_read_and_presence_state_across_tabs`: create its own run-prefixed synthetic accounts, open the recipient account in two pages of one browser context, keep a separate sender context, send a message while the recipient chat is not active, assert unread state, open the chat and assert read state converges in the sender, and assert the recipient remains online while either page/socket is connected. After the final page closes, wait for the Phase 5 disconnect/lease contract and assert offline once it is reached.
- [ ] **Step 4: Add reconnect recovery** named `loads_history_after_socket_reconnect_without_resending`: call `browserContext.setOffline(true)` for the recipient, send one persisted message from the other context, call `setOffline(false)`, and assert history shows exactly one copy without a client resend.
- [ ] **Step 5: Add the Extended features scenario** named `persists_theme_notifications_favorites_profile_and_typing`: verify theme and notification settings survive reload, display-name editing persists while username remains read-only, the profile modal opens/closes accessibly and reflects the current session connection state, typing is visible only to the other member, Favorites is owner-only and its Unicode message remains after reload, and disabling notifications suppresses the in-app toast and local sound.
- [ ] **Step 6: Add a mockup-based navigation/responsive scenario** named `navigates_auth_shell_chat_and_profile_on_desktop_and_narrow_viewport`: registration includes backend-required email, login reaches `/chats`, shared navigation remains available, the own-profile modal opens from the shell, and narrow viewport navigation moves between list and conversation without losing the selected chat. Compare layout structure to the five files in `Makets/`; use screenshots only as visual references, not application assets.
- [ ] **Step 7: Add photo and avatar browser flows** when Phase 7 is accepted. Keep `uploads_and_renders_authorized_photo` for chat attachments; add owner avatar upload/replace/remove in the profile modal and verify the new avatar appears in shell/chat surfaces for viewers allowed by profile visibility. Keep MIME/size boundaries and unauthorized-user checks in backend E2E tests.
- [ ] **Step 8: Add the Playwright global teardown** in `frontend/e2e/global-teardown.ts`: after tests close all pages/contexts, resolve the repository root from `import.meta.url` and run `docker compose -p swiftalk-phase9-e2e -f docker-compose.yml -f docker-compose.phase9-e2e.yml --profile phase9-e2e run --rm -e PHASE9_E2E_RUN_ID=<run-id> phase9-e2e-cleanup` using that root as `cwd`. Pass the generated run ID as one `execFileSync` argument, not through a shell. Construct the argument array to include `--env-file .env.phase9-e2e` only when that file exists; CI uses inherited `GITHUB_ENV` values. Fail teardown if cleanup exits nonzero. Browser test code never connects directly to PostgreSQL or Redis.
- [ ] **Step 9: Validate Playwright test discovery** with `cd frontend; npx playwright test --list`; expected: all declared browser scenarios are discovered and the config loads without requiring a running stack. Run the actual suite only after Task 4 has created and validated its Compose stack.

### Task 4: Add an isolated browser-test Compose profile

**Files:**
- Create: `docker-compose.phase9-e2e.yml`
- Create: `messenger-backend/scripts/cleanup-phase9-playwright.mjs`
- Test: `messenger-backend/scripts/cleanup-phase9-playwright.test.mjs`
- Modify: `messenger-backend/package.json` to add cleanup and Node built-in test scripts; no new dependencies or lockfile change
- Modify: `messenger-backend/Dockerfile` to add the test target; modify `frontend/Dockerfile`, `.env.example`, `messenger-backend/.env.example` only if the current accepted images/config cannot support the test profile

**Interfaces:**
- Produces: a single-backend local test stack with DB `swiftalk_phase9_e2e_test`, Redis DB 5, app endpoints on loopback, test-only upload storage, and a guarded cleanup service.

- [ ] **Step 1: Define the Phase 9 profile** by overriding the `postgres` service's `POSTGRES_DB` to `swiftalk_phase9_e2e_test`, setting backend `DATABASE_URL=postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@postgres:5432/swiftalk_phase9_e2e_test?schema=public`, using Redis `redis://redis:6379/5`, and applying migrations before backend health. Do not rely on a service-level `POSTGRES_DB` value to interpolate another Compose field. Do not reuse the demo named volumes: run it with Compose project name `swiftalk-phase9-e2e` so its volumes/network are independently namespaced.
- [ ] **Step 2: Configure backend, frontend, and cleanup service** to use `FRONTEND_ORIGIN=http://localhost:3000`, `NEXT_PUBLIC_API_URL=http://localhost:4000`, `AUTH_COOKIE_SECURE=false`, and distinct required `PHASE9_E2E_JWT_SECRET` / `PHASE9_E2E_CSRF_SECRET` values mapped to `JWT_SECRET` / `CSRF_SECRET` for backend. Pass `PHASE9_E2E_DATABASE_URL=postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@postgres:5432/swiftalk_phase9_e2e_test?schema=public` and `REDIS_URL=redis://redis:6379/5` to the cleanup service; pass `PHASE9_E2E_RUN_ID` at cleanup invocation. Require both test secrets at Compose config time and follow the phase 4 minimum secret format/length. Publish only frontend/backend ports bound to `127.0.0.1`; PostgreSQL and Redis have no host ports.
- [ ] **Step 3: Implement guarded cleanup** in `cleanup-phase9-playwright.mjs` and export `validateCleanupTarget(databaseUrl, redisUrl, runId)` plus a pure run-owned-user selector for tests. Validate database name, Redis DB, and lowercase UUID before importing/connecting Prisma or Redis; select only users whose email starts with `p9e2e_${runId}_` (the full UUID is part of the email; do not depend on the shorter username). Before deleting anything, abort cleanup if any selected user's chat also contains a non-run user; never alter a chat or participant owned by another account. Otherwise remove only the selected users' avatar files, run-owned attachment files/rows when Phase 7 is accepted, then their messages, participants, chats, and users in dependency order. Resolve every stored key under `UPLOAD_STORAGE_DIR` and reject paths outside that directory. Remove only each test user's three Phase 5 keys: `swifttalk:presence:user:${userId}:connections`, `swifttalk:presence:user:${userId}:lease`, and `swifttalk:presence:user:${userId}:pending-offline`. Never scan/delete broad Redis patterns, touch non-test users/chats/files, or drop a DB. Add backend scripts `cleanup:phase9-e2e` and `test:cleanup:phase9-e2e` (`node --test scripts/cleanup-phase9-playwright.test.mjs`); tests reject wrong DB, wrong Redis DB, malformed run ID, and mixed-ownership chats before mutation, and prove the selector/cleanup changes only data with the full email prefix.
- [ ] **Step 4: Add the cleanup Compose service and Docker target**: split the backend Dockerfile's current build/prune stage so a `test` target inherits the compiled app, generated Prisma client, cleanup script, and dev dependencies before production pruning; retain a separately pruned production runtime image. Set the cleanup service build target to `test`, use the internal network, exact test DB URL, Redis DB 5, `UPLOAD_STORAGE_DIR=/app/uploads`, and mount the same dedicated `phase9_e2e_uploads` volume used by the test backend. Set its command to `npm run cleanup:phase9-e2e`, make it depend on healthy `postgres` and `redis`, publish no ports, and do not mount demo photo storage.
- [ ] **Step 5: Isolate photo writes** by explicitly overriding the backend mount targeting `/app/uploads` with dedicated named volume `phase9_e2e_uploads`; mount that same volume in the cleanup service. Never mount the demo `uploads_data` volume in this profile; verify an uploaded test image cannot appear in the demo volume.
- [ ] **Step 6: Prepare the local E2E environment file** `.env.phase9-e2e` with `POSTGRES_USER=swiftalk_test`, `POSTGRES_DB=swiftalk_phase9_e2e_test`, a random `POSTGRES_PASSWORD`, distinct random `PHASE9_E2E_JWT_SECRET` and `PHASE9_E2E_CSRF_SECRET`, `JWT_SECRET`/`CSRF_SECRET` mapped to those values, `FRONTEND_ORIGIN=http://localhost:3000`, `AUTH_COOKIE_SECURE=false`, and `NEXT_PUBLIC_API_URL=http://localhost:4000`. Generate each secret independently with Node `crypto.randomBytes(32).toString('base64url')`; do not paste secret values into tracked files or logs. Keep the file ignored by the existing root `.gitignore` rule `.env*`; do not copy demo secrets into it.
- [ ] **Step 7: Run cleanup guard tests** with `cd messenger-backend; npm run test:cleanup:phase9-e2e`; expected: invalid DB/Redis/run IDs fail before client connections and cleanup selectors match only this run's prefix.
- [ ] **Step 8: Validate Compose without exposing interpolated secrets** with `docker compose --env-file .env.phase9-e2e -p swiftalk-phase9-e2e -f docker-compose.yml -f docker-compose.phase9-e2e.yml --profile phase9-e2e config --quiet`. Repeat the same invocation with `config --format json`, capture and parse it in PowerShell memory, and assert that only frontend/backend publish ports on `127.0.0.1`, PostgreSQL/Redis publish none, the app DB URL names `swiftalk_phase9_e2e_test`, Redis URL selects DB 5, and the photo mount is the project-scoped `phase9_e2e_uploads`; print only pass/fail, never the resolved config or environment values.
- [ ] **Step 9: Run and stop the browser stack**: if the regular app occupies ports 3000/4000, stop only its `backend frontend` services with `docker compose stop backend frontend`; start the test stack with `docker compose --env-file .env.phase9-e2e -p swiftalk-phase9-e2e -f docker-compose.yml -f docker-compose.phase9-e2e.yml --profile phase9-e2e up -d --build postgres redis backend frontend`, then confirm backend and frontend health checks pass. From `frontend`, run `npm run test:e2e:install` and `npm run test:e2e` twice; global teardown runs guarded cleanup even when a scenario fails. Stop only the test app services with the same project name/files/env file and `stop backend frontend`; retain all volumes and never use `down -v`. If the regular app was stopped, restore it with `docker compose up -d backend frontend`.

### Task 5: Add CI for the supported default MVP path

**Files:**
- Create: `.github/workflows/ci.yml`
- Modify: frontend/backend package scripts only if CI needs a stable non-mutating command

**Interfaces:**
- Produces: pull-request and push checks for frontend/backend install, lint, build, unit tests, and the isolated Phase 9 Playwright suite.

- [ ] **Step 1: Add the workflow triggers and permissions**: run on pull requests and pushes to the repository's default branch on `ubuntu-latest`; set `permissions: contents: read`; use the repository's Node version from Dockerfiles (`22`) and `npm ci` with the two committed lockfiles.
- [ ] **Step 2: Add backend checks** from `messenger-backend`: `npm ci`, `npm exec -- eslint "src/**/*.ts" "test/**/*.ts"`, `npm run build`, `npm test -- --runInBand`, and `npm run test:cleanup:phase9-e2e`. Do not call the existing auto-fixing `npm run lint` script.
- [ ] **Step 3: Add frontend checks** from `frontend`: `npm ci`, `npm run lint`, and `npm run build` with `NEXT_PUBLIC_API_URL=http://localhost:4000` set for the build step.
- [ ] **Step 4: Add isolated Playwright CI**: generate `PHASE9_E2E_JWT_SECRET`, `PHASE9_E2E_CSRF_SECRET`, and `POSTGRES_PASSWORD` as distinct 32-byte base64url values using Node `crypto.randomBytes(32).toString('base64url')`; also set `JWT_SECRET`/`CSRF_SECRET` to the respective test secrets, `POSTGRES_USER=swiftalk_test`, `POSTGRES_DB=swiftalk_phase9_e2e_test`, `FRONTEND_ORIGIN=http://localhost:3000`, `AUTH_COOKIE_SECURE=false`, and `NEXT_PUBLIC_API_URL=http://localhost:4000` in `GITHUB_ENV` without printing secret values. From `frontend`, run `npx playwright install --with-deps chromium`; from the repository root run `docker compose -p swiftalk-phase9-e2e -f docker-compose.yml -f docker-compose.phase9-e2e.yml --profile phase9-e2e up -d --build --wait --wait-timeout 120 postgres redis backend frontend`, then run `npm run test:e2e` from `frontend`. The generated username must use the account-UUID-bounded format in Task 3 and email must retain the full run UUID prefix for cleanup. Do not upload traces, screenshots, environment files, database dumps, photos, or logs as artifacts because browser traces can contain authenticated request metadata.
- [ ] **Step 5: Keep guarded backend database E2E suites separate**: local acceptance invokes each suite only with its accepted phase-specific test Compose configuration and database guard. The required CI workflow runs DB-independent backend unit tests and the isolated Playwright E2E; do not point exact-name guarded suites at a shared database or include the optional Phase 8 multi-instance profile.
- [ ] **Step 6: Validate the workflow locally** with `actionlint .github/workflows/ci.yml` and run every non-CI-dependent workflow command; install the current `actionlint` release if it is unavailable rather than skipping validation. Expected: no workflow syntax findings, commands match package scripts, and no workflow step has write, publish, release, or deployment permissions.

### Task 6: Add minimal safe application logging

**Files:**
- Modify: `messenger-backend/src/main.ts`
- Modify only as evidence requires: realtime connection lifecycle or upload error owner files
- Test: corresponding logging/error-handling specs

**Interfaces:**
- Produces: concise lifecycle and sanitized startup/error logs useful during local demonstration, with no message content or authentication material.

- [ ] **Step 1: Add tests for the log boundary**: startup failure and representative auth/realtime/upload failures do not log passwords, JWT/session/CSRF values, cookies, authorization headers, message bodies, original filenames, or local filesystem paths.
- [ ] **Step 2: Add minimal structured lifecycle logs** for application start/stop and sanitized unexpected failures using the existing Nest logger; include only event name, service, and safe error classification. Do not add request-body logging, per-message content logging, a new logging dependency, or verbose Redis payload logging.
- [ ] **Step 3: Run focused logging tests, backend lint, and build**; expected: safe fields remain useful and secret values are absent from captured logs.

### Task 7: Verify fresh startup and document demo-data transfer

**Files:**
- Create: `docs/runbooks/demo-data-transfer.md`
- Update: `README.md`, `messenger-backend/README.md`, `frontend/README.md`
- Update: `docs/research/phase-9-qa-matrix.md`

**Interfaces:**
- Produces: a repeatable local clean-start checklist and optional, verified transfer procedure for synthetic demonstration data and photos.

- [ ] **Step 1: Verify the default stack's clean startup** with `docker compose -p swiftalk-phase9-smoke up -d --build` using fresh project-scoped volumes; if ports 3000/4000 are occupied, stop only the regular `backend frontend` with `docker compose stop backend frontend`. Confirm migrations from the checked-in Prisma history complete and backend/frontend health checks pass; register two fictional accounts, exchange a message, and upload/read a photo when Target MVP is included. Stop only `backend frontend` in the smoke project and restore the regular app with `docker compose up -d backend frontend` if it was stopped. Do not remove or reset any existing project volume.
- [ ] **Step 2: Document safe PostgreSQL export** with a preflight that confirms the selected Compose project/service and exact demo DB name. In PowerShell set `$backupDir = Join-Path $env:LOCALAPPDATA 'SwifTalk\backups'` and create it if absent. Run `docker compose exec -T postgres sh -c 'pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f /tmp/swiftalk-demo.dump'` inside the Postgres container, then `docker compose cp postgres:/tmp/swiftalk-demo.dump (Join-Path $backupDir 'swiftalk-demo.dump')`. Verify and record SHA-256 with `Get-FileHash -Algorithm SHA256`; do not stream binary output through Windows PowerShell redirection or store the dump in Git.
- [ ] **Step 3: Document safe restore** by verifying the copied archive's SHA-256 against the recorded source checksum, then checking whether the chosen destination DB name already exists. If it exists, stop and choose a different unused name; never restore into an existing DB. For a new name such as `swiftalk_demo_restore`, run `docker compose exec -T postgres sh -c 'createdb -U "$POSTGRES_USER" swiftalk_demo_restore'`. Copy the archive into the target container with `docker compose cp (Join-Path $backupDir 'swiftalk-demo.dump') postgres:/tmp/swiftalk-demo.dump`, then run `docker compose exec -T postgres sh -c 'pg_restore --no-owner --no-privileges --exit-on-error -U "$POSTGRES_USER" -d swiftalk_demo_restore /tmp/swiftalk-demo.dump'`. Never use `--clean` or drop an existing DB. Update the target Compose environment so `POSTGRES_DB=swiftalk_demo_restore` (or the selected new name); this makes the backend `DATABASE_URL` point to the restored database without replacing the PostgreSQL volume. Start the matching app version so its existing Prisma migration command updates that database, then verify users/chats/messages and message-history access.
- [ ] **Step 4: If Phase 7 is accepted, document separate image-volume transfer** with `docker compose exec -T backend tar -C /app/uploads -cf /tmp/swiftalk-uploads.tar .`, copy it using `docker compose cp backend:/tmp/swiftalk-uploads.tar (Join-Path $backupDir 'swiftalk-uploads.tar')`, and record its SHA-256. On the target, verify that checksum, restore it into a new empty target image volume using `docker compose cp (Join-Path $backupDir 'swiftalk-uploads.tar') backend:/tmp/swiftalk-uploads.tar` followed by `docker compose exec -T backend tar -C /app/uploads -xf /tmp/swiftalk-uploads.tar`. Verify both attachment and avatar metadata match available files; do not assume `pg_dump` contains image bytes.
- [ ] **Step 5: Test the transfer runbook** using a disposable project-scoped source fixture and a separate fresh target project/empty DB; include a fresh target photo volume and verify photo access only when Phase 7 is accepted. Export, restore, run Prisma migration catch-up, verify users/chats/messages, and confirm the source and normal demo volumes were not modified.
- [ ] **Step 6: Record the tested procedure and limitations**: source/target project versions, DB/archive checksums, restore result, and whether photos were included. Use only fictional data; never add credentials, actual user data, dumps, or photo archives to the repository.
- [ ] **Step 7: Update README files** with local startup, test, CI status meaning, and a link to the transfer runbook. Update the roadmap only with Phase 9 acceptance outcome and any remaining Target MVP/Research Extension boundary.

### Task 8: Final acceptance and review

**Files:**
- Review the Phase 9 worktree diff and the Task 1 QA matrix

**Interfaces:**
- Produces: evidence-backed Phase 9 result and a small, phase-owned commit set.

- [ ] **Step 1: Run required backend checks**: focused unit tests, required guarded integration/E2E suites for phases 2–6, Phase 7 attachment suites when in scope, cleanup guard tests, build, and non-mutating lint; use only each phase's dedicated test DB/Redis contract. Phase 8 stays optional.
- [ ] **Step 2: Run required frontend checks**: lint, build, and the isolated Playwright suite; expected: repeatable two-user messaging and reconnect flows pass.
- [ ] **Step 3: Run Docker Compose validation** for the default stack and Phase 9 E2E profile with quiet validation plus in-memory assertions; print only pass/fail and do not expose resolved secrets. Confirm default startup does not enable the Phase 8 adapter or alter its normal transport.
- [ ] **Step 4: Review every roadmap row** in `phase-9-qa-matrix.md`; mark pass only with a command/test result or an observed manual flow, and list deferred optional checks separately.
- [ ] **Step 5: Review the full diff and stage only Phase 9-owned changes**. Confirm no user changes, secrets, test dumps, generated Playwright artifacts, demo uploads, or unrelated earlier-phase files are included.
- [ ] **Step 6: Commit Phase 9 changes** only after the required checks and acceptance matrix pass; do not mark the MVP ready if a Core requirement fails.

## Completion Criteria

- Every Phase 9 roadmap check maps to a named automated test or documented observed smoke flow, with failures and deferred optional items explicit.
- Backend and frontend lint/build/unit checks pass; database-backed suites run only on their guarded phase-specific databases.
- The isolated Playwright suite verifies two-user registration/search/chat/message delivery, required-email auth flow, mockup-based shell/profile navigation, read/unread convergence, multiple tabs, reconnect history repair, theme/settings/Favorites/profile editing, and authorized chat-photo/avatar display when Phase 7 is in scope.
- The Playwright global teardown removes only the current run's uniquely prefixed data; its guard tests prove invalid DB/Redis/run-ID targets are rejected before connecting and leave unrelated users, chats, files, and Presence keys untouched.
- CI checks pass for the default single-instance path; it does not publish or deploy artifacts and does not depend on Phase 8 Research Extension.
- Logs contain useful lifecycle/error context without credentials, cookies, user message contents, or local file paths.
- A clean project-scoped Docker startup succeeds without touching existing databases/volumes.
- The optional transfer runbook correctly handles PostgreSQL data and the separate image volume containing chat photos and profile avatars, restores into a new empty destination, and leaves Prisma migrations as the schema source of truth.
- README and roadmap reflect verified behavior; only Phase 9-owned changes are committed.

## Recovery

- If Phase 9 browser E2E fails, preserve Playwright traces locally, identify whether the failure is in the test, UI, HTTP, Socket.IO, or backend contract, and fix the owning layer. Do not weaken cookie, CSRF, Origin, or membership checks to make the test pass.
- If the isolated Compose profile fails, stop only project `swiftalk-phase9-e2e`; keep its volumes for diagnosis. Never run `down -v`, remove the normal project volumes, or point the suite to demo data.
- If CI fails because of an earlier phase contract, report the owning test/phase and update that phase's plan or code before changing the Phase 9 acceptance criteria.
- If demo restore fails, keep the source dump and photo archive unchanged, restore again only into another new empty destination DB/volume, and do not clean or overwrite the existing destination.
- If tests reveal an API/schema change is necessary, amend the owning phase contract and the relevant plan before implementing the breaking change.

## References

- `docs/SWIFTALK-MVP-ROADMAP.md`
- `docs/superpowers/plans/2026-11-26-phase-4-realtime-messaging.md`
- `docs/superpowers/plans/2026-11-26-phase-5-redis-presence.md`
- `docs/superpowers/plans/2026-11-30-phase-6-statuses-and-user-experience.md`
- `docs/superpowers/plans/2026-11-30-phase-7-photo-attachments.md`
- `docs/superpowers/plans/2026-11-30-phase-8-redis-adapter-scaling.md`
- [Playwright documentation](https://playwright.dev/docs/intro)
- [GitHub Actions documentation](https://docs.github.com/actions)
- [PostgreSQL `pg_dump` documentation](https://www.postgresql.org/docs/current/app-pgdump.html)
- [PostgreSQL `pg_restore` documentation](https://www.postgresql.org/docs/current/app-pgrestore.html)
