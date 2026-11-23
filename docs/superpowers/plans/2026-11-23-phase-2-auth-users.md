# Phase 2 Authentication and Users Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a user of the local Docker Compose demo register, sign in and out, manage their profile and preferences, and find another test user safely.

**Architecture:** NestJS remains the API and Next.js App Router provides the account and user discovery screens. The API issues the existing short-lived JWT only in an HttpOnly cookie; cookie-authenticated mutations require a CSRF token and the configured exact frontend origin. PostgreSQL stores the user’s theme and notification preference.

**Tech Stack:** NestJS 11, TypeScript, Passport JWT/local, Prisma 7, PostgreSQL 16, `cookie-parser`, `csrf-csrf`, Next.js 16, React 19, Jest, Supertest, Docker Compose.

**Spec:** `docs/SWIFTALK-MVP-ROADMAP.md`, sections “Каким должен быть MVP”, “Границы MVP и уровни готовности”, and “Фаза 2. Авторизация и пользователи”.

## Global Constraints

- Phase 0 is already implemented. Reuse its existing Docker Compose services, images, health checks, configuration, and volumes; do not rerun Phase 0 or recreate the stack from scratch.
- Phase 1 must be implemented and accepted before this plan starts; inspect its resulting code and preserve existing work.
- Start Phase 2 with Task 0, a preflight audit of the completed Phase 0 infrastructure against the updated localhost-only requirement. Make only the targeted corrections described there if actual files or runtime configuration have drifted.
- Run the demo on one host with Docker Compose and open it through `http://localhost`; do not expose app ports to the LAN or public internet. Use test accounts and fabricated data.
- Keep successful API response bodies unwrapped; use the common error format established in Phase 1.
- Keep unit/e2e configuration valid under the strengthened secret validation by supplying fixed, test-only base64url fixtures that decode to at least 32 bytes; never copy those fixtures into runtime env files.
- Keep JWT lifetime at one hour; never return a token in JSON or store it in browser storage.
- Set the auth cookie as `HttpOnly`, `SameSite=Lax`, `Path=/`, without `Domain`, and with a one-hour lifetime. Require explicit `AUTH_COOKIE_SECURE=true|false`; use `false` for the local HTTP demo and `true` only when HTTPS is actually used.
- Require CSRF protection for every state-changing cookie-authenticated endpoint, including registration and login; enforce exact configured `Origin` for unsafe browser requests as defense in depth.
- Keep CORS credentialed and limited to the exact configured frontend origin; allow only `GET`, `POST`, `PATCH`, and `OPTIONS`, with `Content-Type` and `X-CSRF-Token` headers.
- Validate request DTOs strictly; never expose password hashes, password values, or another user's email through public profile/search responses.
- Derive the target user for self-service changes from the authenticated principal, never from a client-supplied user ID.
- Bound user search to a minimum query length and at most 20 results; do not expose an unbounded user listing.
- Preserve unrelated and pre-existing work. Do not commit files or hunks outside this phase.
- After each task's checks pass, commit only that task's Phase 2 changes; inspect shared-file diffs and stage only Phase 2 hunks.
- Do not publish this demo or expose its ports to the LAN; do not add HTTPS infrastructure, refresh tokens, account recovery, final demo-data export, or chat screens in this phase. Keep Prisma migrations as the source of schema changes; prepare any portable test-data dump during final QA after the schema is stable.

## Review Focus

- Missing, expired, invalid, or malformed auth cookie: protected API returns the Phase 1 unauthorized error shape and no private user data; test in Tasks 2 and 5.
- Missing/invalid CSRF cookie or header: unsafe request is rejected with the Phase 1 common error body (not Express's default HTML/error response); test middleware behavior and HTTP response shape in Tasks 1, 2, and 5.
- Missing or incorrect CSRF token, or an untrusted `Origin` on register/login/logout/profile updates: reject the mutation; test in Tasks 1, 2, 3, and 5.
- Duplicate email/username and unknown username versus wrong password: return controlled errors without exposing database details or which credential was wrong; test in Tasks 2 and 5.
- Search input with `@`, whitespace, too few characters, SQL-like characters, or many matches: validate/normalize safely and return no more than 20 public results; test in Task 3.
- Attempts to patch another account, pass unknown properties, clear the name, or submit invalid preferences: update only the signed-in user's allowed fields or return validation error; test in Tasks 3 and 5.

---

## File Map

- `messenger-backend/src/config/env.validation.ts`, `src/configure-app.ts`, `src/main.ts`, `src/auth/*`, `src/common/csrf/*`: explicit cookie/security configuration, cookie parsing, CSRF issuance/verification, and auth lifecycle.
- `messenger-backend/src/user/*`, `prisma/schema.prisma`, `prisma/migrations/<timestamp>_phase_2_user_preferences/migration.sql`: safe user projections, username search, self-profile/preferences, and persisted settings.
- `messenger-backend/test/auth.e2e-spec.ts`, `test/users.e2e-spec.ts`, and focused `src/**/*.spec.ts`: HTTP and service behavior including cookie and CSRF boundaries.
- `messenger-backend/package.json`, `package-lock.json`, root `.env.example`, Phase 1's `messenger-backend/.env.example`, and `docker-compose.yml`: required middleware dependencies and validated configuration.
- `frontend/app/*`, `frontend/lib/api.ts`, `frontend/lib/types.ts`, `frontend/components/*`: registration, login, account, user search/profile, and typed credentialed API calls.
- `README.md`, `messenger-backend/README.md`, `frontend/README.md`: local setup, endpoint behavior, cookie/CSRF flow, and test-data handling notes.

## Tasks

### Task 0: Reconcile the completed Phase 0 foundation

**Files:**
- Inspect: `docker-compose.yml`, root `.env.example`, `frontend/Dockerfile`, `messenger-backend/Dockerfile`, `messenger-backend/src/main.ts`, `README.md`
- Modify only if the audit finds a mismatch: `docker-compose.yml`, root `.env.example`, `README.md`, `frontend/Dockerfile`, `messenger-backend/Dockerfile`, or `messenger-backend/src/main.ts`.

**Interfaces:**
- Consumes: completed Phase 0 Docker Compose stack and accepted Phase 1 environment/configuration contracts.
- Produces: a verified local-only stack contract before auth work begins:
  - browser URLs are `http://localhost:3000` and `http://localhost:4000`;
  - Compose publishes host ports 3000 and 4000 on `127.0.0.1` only;
  - the backend and frontend processes listen on `0.0.0.0` inside their containers so Docker port forwarding works;
  - PostgreSQL and Redis remain private to the Compose network, with existing named volumes preserved.
- The Phase 0 plan was updated to record the new local-only scope after its implementation. Treat the current working infrastructure as the source of truth and reconcile only drift; do not repeat Phase 0 build or setup tasks.

- [ ] **Step 1: Preserve and inspect the current environment.** Read environment key names and browser URLs without printing secret values; inspect the Compose mappings, Dockerfile host commands, and Phase 0 README. If root `.env` is absent, do not start services or alter volumes until a matching local `.env` is restored; copy `.env.example` only for a fresh database with no existing project data.
- [ ] **Step 2: Check the current Compose state.** If root `.env` exists, run `docker compose config --quiet` and `docker compose ps`; if it does not, use `docker compose --env-file .env.example config --quiet` and `docker compose --env-file .env.example ps` for read-only inspection. Do not start services using `.env.example` unless Task 0 Step 1 established that the project is fresh and a local `.env` has been created. Confirm host mappings are `127.0.0.1:3000->3000` and `127.0.0.1:4000->4000`. Confirm the Compose file still declares `postgres`, `redis`, `backend`, `frontend`, and the existing named volumes. If containers are stopped, inspect only rendered port fields in PowerShell. With `.env`, run `$composeRenderedConfig = docker compose config --format json | ConvertFrom-Json`; without `.env`, run `$composeRenderedConfig = docker compose --env-file .env.example config --format json | ConvertFrom-Json`. Then inspect the backend and frontend `ports` fields using `Select-Object host_ip,published,target`. Expected output has `host_ip=127.0.0.1` for both services. Do not print the full rendered configuration because it contains environment values.
- [ ] **Step 3: Repair only confirmed drift.** If a host port is published on all interfaces, change only that mapping to `127.0.0.1:<host-port>:<container-port>`. If an existing `.env` has different browser URLs, change only `FRONTEND_ORIGIN` and `NEXT_PUBLIC_API_URL` to localhost; preserve its secret values and other settings. Align `.env.example` and README when needed. If a process binds only to container loopback, change its container host to `0.0.0.0`. Keep service names, image setup, health checks, existing database volumes, and all other user `.env` values intact; never run `docker compose down -v`.
- [ ] **Step 4: Recheck the repaired or already-correct foundation.** Validate Compose with the same env-file choice as Step 2 (`docker compose config --quiet` when `.env` exists, otherwise `docker compose --env-file .env.example config --quiet`). If no files changed and the stack was already running, verify `Invoke-WebRequest http://localhost:3000` and `Invoke-WebRequest http://localhost:4000/health` without restarting it. If the stack was stopped or only host port/backend runtime settings changed, apply with `docker compose up -d` using the restored local `.env`. If `NEXT_PUBLIC_API_URL`, a Dockerfile, or application host-binding source changed, use `docker compose up --build -d` with the restored local `.env` because the frontend API URL is compiled into its image. Check `docker compose ps` and confirm health checks become healthy. Expected: the Phase 0 stack works through localhost and host ports remain loopback-only.
- [ ] **Step 5: Commit only if Task 0 changed files.** Stage only the targeted Phase 0 compatibility corrections; if the audit found no drift, make no Task 0 commit.

### Task 1: Add explicit cookie and CSRF infrastructure

**Files:**
- Modify: `messenger-backend/src/config/env.validation.ts`
- Modify: `messenger-backend/src/configure-app.ts`, `messenger-backend/src/main.ts`
- Create: `messenger-backend/src/common/csrf/csrf.module.ts`, `messenger-backend/src/common/csrf/csrf.service.ts`
- Create: `messenger-backend/src/auth/auth-cookie.ts`
- Test: `messenger-backend/src/configure-app.spec.ts`, `messenger-backend/src/config/env.validation.spec.ts`
- Create: `messenger-backend/src/common/csrf/csrf.service.spec.ts`
- Modify: `messenger-backend/test/app.e2e-spec.ts` to provide valid test-only Phase 2 env values before importing `AppModule`
- Modify: `messenger-backend/package.json`, `messenger-backend/package-lock.json`, root `.env.example`, `messenger-backend/.env.example`, `docker-compose.yml`

**Interfaces:**
- Consumes: Phase 1 `ConfigService`, validated `FRONTEND_ORIGIN`, exact-origin CORS callback, and common HTTP error filter.
- Produces: validated required `AUTH_COOKIE_SECURE: boolean`, plus independent `JWT_SECRET` and `CSRF_SECRET` values, each generated from at least 32 cryptographically random bytes. Encode generated values as base64url (`node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`); reject missing, malformed, shorter-than-32-byte, placeholder, or equal secrets at startup. Produce `csrfService.issue(request: Request, response: Response): { csrfToken: string }`; `AUTH_COOKIE_NAME = 'swifttalk_session'`; `setAuthCookie(response: Response, token: string, secure: boolean): void`; `clearAuthCookie(response: Response, secure: boolean): void`; and middleware setup that parses cookies before CSRF verification.
- Use `cookie-parser` and `csrf-csrf` Express middleware; NestJS 11 does not have the built-in CSRF feature documented for NestJS 12.1+. Configure `getSessionIdentifier` as the authenticated JWT cookie value when present and the literal `anonymous` before login; use the library's signed double-submit token as the protection for the anonymous flow. `GET /auth/csrf` will use the service in Task 2. Ignore only safe methods (`GET`, `HEAD`, `OPTIONS`). A token issued before login must fail after login, so the client fetches a fresh token; logout also requires a token bound to the current JWT cookie, then the client fetches a fresh anonymous token. Do not implement custom token cryptography.
- CSRF token cookie is HttpOnly, `SameSite=Lax`, `Path=/`, and uses the same explicit `Secure` setting as the auth cookie. Set the cookie name to `swifttalk_csrf` so the library's HTTPS-oriented `__Host-` example default does not interfere with the local HTTP demo. Return the corresponding request token only in the `GET /auth/csrf` response body. The frontend keeps it in memory and sends it in `X-CSRF-Token`.
- For unsafe browser requests, reject a present `Origin` unless it exactly matches `FRONTEND_ORIGIN`; requests without `Origin` remain usable for non-browser clients, which still need a valid CSRF token for cookie-authenticated writes. Browser requests use `FRONTEND_ORIGIN=http://localhost:3000` and `NEXT_PUBLIC_API_URL=http://localhost:4000` on the same host.
- Keep cookie serialization options in one exported auth-cookie helper, with `AUTH_COOKIE_SECURE` controlling only `Secure`; JWT expiry remains one hour.

- [ ] **Step 1: Install CSRF and cookie middleware dependencies.** From the repository root, run each command in a fresh shell: `cd messenger-backend; npm install csrf-csrf cookie-parser`; `cd messenger-backend; npm install --save-dev @types/cookie-parser`. Expected: package manifest and lockfile list dependencies in the correct sections.
- [ ] **Step 2: Add failing configuration and CSRF tests.** Cover missing/invalid/placeholder `JWT_SECRET` and `CSRF_SECRET`, values that decode to fewer than 32 random bytes, equal secrets, missing/invalid `AUTH_COOKIE_SECURE` (accept only `true` or `false`), cookie-parser ordering, token issuance, acceptance of a matching token, rejection of absent/incorrect tokens on unsafe methods, invalidation when the auth cookie changes, safe-method bypass, and the Phase 1 error response shape for CSRF rejection.
- [ ] **Step 3: Run the focused tests** with `cd messenger-backend; npm test -- --runInBand --runTestsByPath config/env.validation.spec.ts configure-app.spec.ts common/csrf/csrf.service.spec.ts` and `cd messenger-backend; npm run test:e2e -- --runInBand --runTestsByPath test/app.e2e-spec.ts`. Set valid test-only `JWT_SECRET`, `CSRF_SECRET`, and `AUTH_COOKIE_SECURE` values in the app e2e fixture first. Expected: new focused assertions fail before implementation; the existing app e2e baseline remains green and does not fail configuration validation.
- [ ] **Step 4: Add the validated environment settings.** Extend the Phase 1 env schema without removing existing required values; validate both JWT and CSRF secrets as distinct base64url values decoding to at least 32 bytes, and parse required `AUTH_COOKIE_SECURE` as exactly `true` or `false`. Add clearly invalid placeholder values to both env examples, document the generation command, and map `CSRF_SECRET` and `AUTH_COOKIE_SECURE` into the Compose backend environment. Ensure startup errors name the invalid key without echoing its value.
- [ ] **Step 5: Implement cookie parsing, CSRF middleware and exact unsafe-request Origin checks** in the existing Express bootstrap path. Ensure CSRF middleware errors produce the Phase 1 JSON error contract with HTTP 403 and no raw library details; verify this through an HTTP-level test because global Nest exception filters may not handle errors raised before the route pipeline. Configure CORS methods as `GET`, `POST`, `PATCH`, and `OPTIONS`, and headers as `Content-Type` and `X-CSRF-Token`, while retaining the exact origin and credentials settings.
- [ ] **Step 6: Implement the auth cookie helper and CSRF service** with the interfaces above; keep the CSRF signing secret independent from `JWT_SECRET`, and do not log tokens, cookies, or secrets.
- [ ] **Step 7: Run focused tests and backend build.** Run the Task 1 test command and `cd messenger-backend; npm run build`. Expected: all focused tests pass and build exits 0.
- [ ] **Step 8: Review the configuration diff** to confirm localhost HTTP works with `Secure=false`, HTTPS can explicitly enable `Secure`, both env-example paths are correct, and no unrelated Phase 1 work was overwritten.
- [ ] **Step 9: Commit Task 1 changes** after staging only the Phase 2 configuration, middleware, cookie helper, dependencies, env examples, Compose, and tests.

### Task 2: Implement registration, cookie login/logout, and current-user endpoint

**Files:**
- Modify: `messenger-backend/src/auth/auth.controller.ts`, `messenger-backend/src/auth/auth.service.ts`, `messenger-backend/src/auth/auth.module.ts`, `messenger-backend/src/auth/jwt.strategy.ts`, `messenger-backend/src/auth/local.strategy.ts`
- Modify: `messenger-backend/src/user/dto/create-user.dto.ts`, `messenger-backend/src/user/user.service.ts`
- Modify: `messenger-backend/src/auth/auth.service.spec.ts`
- Create: `messenger-backend/src/auth/local.strategy.spec.ts`
- Test: `messenger-backend/src/auth/jwt.strategy.spec.ts`
- Create: `messenger-backend/test/auth.e2e-spec.ts`

**Interfaces:**
- Consumes: Task 1 `csrfService`, cookie helper and validated configuration; Phase 1 error response contract.
- Produces:
  - `POST /auth/register` accepts the validated `CreateUserDto`, requires CSRF, returns HTTP 201 with the safe self projection, and does not log the user in automatically.
  - `POST /auth/login` requires CSRF and existing login throttling, sets the one-hour auth cookie, and returns the safe self projection with no token.
  - `POST /auth/logout` requires CSRF, clears the auth cookie with the same `Path`, `SameSite`, `Secure`, and `Domain` settings, and returns HTTP 204.
  - `GET /auth/csrf` returns `{ csrfToken: string }` and sets the CSRF cookie; client fetches a fresh token after login/logout because the auth identity changes.
  - `GET /auth/me` requires the JWT cookie and returns only the authenticated user's own safe profile and preferences (preferences are added in Task 3; initially return the defined safe profile fields).
- JWT strategy reads only the named auth cookie; bearer extraction is removed for this phase. Keep the existing one-hour JWT lifetime and minimal subject claims. Do not add refresh tokens or server-side session storage.
- This change applies to HTTP Passport guards only. Leave Socket.IO handshake authentication for Phase 4 and do not alter gateway authentication in this phase.
- `AuthService.createSessionToken(user: Pick<User, 'id' | 'username'>): string` produces the signed token for the controller; the controller sets the cookie and returns only the safe response projection.
- Both registration and login are rate limited to at most five requests per IP per minute, using the existing Nest throttler. Missing username and wrong password have the same generic HTTP 401 response.
- Phase 1 already enforces the registration minimum of 8 Unicode code points and the bcrypt 72-byte UTF-8 limit, and rejects over-limit login passwords before user lookup. Preserve the shared `auth/password-policy.ts` checks and tests; do not duplicate them in `LocalStrategy`. Phase 2 adds any remaining field bounds. Keep bcrypt hash cost at 10.
- Map duplicate unique fields to the Phase 1 conflict error without returning Prisma codes, SQL details, or identifying which field matched.

- [ ] **Step 1: Extend auth service, local strategy and e2e tests.** Cover register safe response, duplicate registration, login success and generic failure, no token in JSON, email maximum of 254 characters, username bounds of 3–32 characters, preservation of the existing Unicode-code-point minimum and 72-byte multibyte UTF-8 checks, rejection of an over-limit login password before user lookup, JWT cookie flags for both `AUTH_COOKIE_SECURE` values, cookie-only JWT extraction, CSRF on register/login/logout, common error JSON on CSRF rejection, logout clearing cookie attributes, authenticated `/auth/me`, and throttling on both register and login.
- [ ] **Step 2: Run tests to confirm expected failures.** Run `cd messenger-backend; npm test -- --runInBand --runTestsByPath auth/auth.service.spec.ts auth/local.strategy.spec.ts auth/jwt.strategy.spec.ts` and `cd messenger-backend; npm run test:e2e -- --runInBand --runTestsByPath test/auth.e2e-spec.ts`. Expected: new assertions fail because cookie lifecycle and endpoints are not implemented.
- [ ] **Step 3: Implement cookie-based login and current-user authentication.** Update `AuthService` to sign the same short-lived JWT but return/set it only through the controller cookie; configure `JwtStrategy` to extract the cookie and derive the authenticated principal.
- [ ] **Step 4: Implement CSRF-protected register, login, logout and `/auth/csrf` endpoints.** Retain the existing throttling on register and login; clear cookies using the shared helper and use generic credential errors.
- [ ] **Step 5: Tighten registration validation and duplicate mapping.** Enforce email length at most 254 characters and username length 3–32 characters without weakening the existing password policy. Map unique conflicts to a safe 409 response.
- [ ] **Step 6: Run focused unit/e2e tests and backend build.** Run the Task 2 unit and e2e commands from Step 2 plus `cd messenger-backend; npm run build`. Expected: auth lifecycle tests pass, no access token appears in a response body, and build exits 0.
- [ ] **Step 7: Commit Task 2 changes** after staging only Phase 2 auth and cookie-authentication hunks.

### Task 3: Add safe profiles, bounded username search, and persisted preferences

**Files:**
- Modify: `messenger-backend/src/user/user.controller.ts`, `messenger-backend/src/user/user.service.ts`, `messenger-backend/src/user/user.module.ts`
- Create: `messenger-backend/src/user/dto/search-users-query.dto.ts`, `messenger-backend/src/user/dto/update-my-profile.dto.ts`
- Test: `messenger-backend/src/user/user.service.spec.ts`
- Modify: `messenger-backend/prisma/schema.prisma`
- Create: `messenger-backend/prisma/migrations/<timestamp>_phase_2_user_preferences/migration.sql`
- Create: `messenger-backend/test/users.e2e-spec.ts`

**Interfaces:**
- Consumes: Task 2 authenticated principal (`userId`) and Task 1 CSRF middleware; Phase 1 migration policy and error shape.
- Produces:
- `GET /users/search?q=...`: authenticated username-prefix search, accepts an optional leading `@`, trims outer whitespace, requires 2–32 username characters after normalization, excludes the caller, and returns at most 20 `{ id, username, name }` results. Registration accepts usernames of 3–32 characters so every valid username can be searched.
- `GET /users/:username`: authenticated public profile `{ id, username, name }`; never returns email or password hash. Declare the static `GET /users/search` route before the `:username` route to prevent route capture.
  - `PATCH /users/me`: authenticated and CSRF-protected; accepts only optional `name`, `theme`, and `notificationsEnabled`, requires at least one field, and updates only `request.user.userId`.
  - `GET /auth/me`: returns `{ id, email, username, name, theme, notificationsEnabled }` for the current user only.
- Add `enum Theme { LIGHT DARK }`, `User.theme Theme @default(LIGHT)`, and `User.notificationsEnabled Boolean @default(true)`. The forward migration preserves existing rows through defaults; do not edit applied migrations or reset databases.
- `name` is trimmed, limited to 80 characters, and may be set to `null` to clear it. Theme accepts only `LIGHT` or `DARK`; notifications accepts only a boolean. Unknown keys and empty patches fail DTO validation.
- Remove the broad `GET /user` all-users endpoint. Keep all Prisma queries on explicit select projections; username search uses a bounded database query, not in-memory filtering.

- [ ] **Step 1: Add failing service and e2e coverage.** Name cases for normalized `@username` prefix search, minimum/maximum query, SQL-like text treated as literal query input, result limit, self exclusion, profile projection, existing-user defaults, patch self-only behavior, null name, valid/invalid preferences, unknown fields, and missing CSRF.
- [ ] **Step 2: Run focused tests.** Run `cd messenger-backend; npm test -- --runInBand --runTestsByPath user/user.service.spec.ts` and `cd messenger-backend; npm run test:e2e -- --runInBand --runTestsByPath test/users.e2e-spec.ts`. Expected: new tests fail on absent search/profile/preferences behavior.
- [ ] **Step 3: Add the preference schema and forward migration.** With `DATABASE_URL` pointed at the isolated Phase 2 PostgreSQL database, run `cd messenger-backend; npx prisma migrate dev --create-only --name phase_2_user_preferences`. Verify the generated SQL adds the enum and columns with defaults for existing rows. Do not point this command at the normal local database.
- [ ] **Step 4: Implement safe user service queries and DTOs.** Add current-user lookup, bounded username search, public profile selection, and update-self operation; remove the unbounded listing route.
- [ ] **Step 5: Implement guarded routes and update `/auth/me`.** Require authentication on search/profile and authentication plus CSRF on `PATCH /users/me`; return only the response projections defined above.
- [ ] **Step 6: Run focused tests, migration validation and backend build.** If the regular Compose stack is running, stop its containers with `docker compose stop` (preserve volumes). Start an isolated stack with `docker compose -p swiftalk-phase2-test up --build -d`; the unique project name gives PostgreSQL a separate project-scoped volume. Confirm the backend applies the migration there. Never point migration checks at the normal user database and never use `docker compose down -v` on existing project data. Run the focused unit/e2e commands and `cd messenger-backend; npm run build`. Expected: tests pass, the migration applies cleanly to the isolated database, and build exits 0. Then stop the isolated project with `docker compose -p swiftalk-phase2-test stop` before restarting the regular stack with `docker compose up -d`; preserve both projects' volumes.
- [ ] **Step 7: Commit Task 3 changes** after staging only the Phase 2 user, schema, migration, and tests.

### Task 4: Build the minimal React authentication and user discovery flow

**Files:**
- Create: `frontend/lib/api.ts`, `frontend/lib/types.ts`
- Create: `frontend/app/login/page.tsx`, `frontend/app/register/page.tsx`, `frontend/app/account/page.tsx`, `frontend/app/users/[username]/page.tsx`
- Modify: `frontend/app/page.tsx`, `frontend/app/layout.tsx`, `frontend/app/globals.css`
- Create: `frontend/components/auth-form.tsx`, `frontend/components/user-search.tsx`, `frontend/components/account-settings-form.tsx`, `frontend/components/theme-provider.tsx`
- Modify: `frontend/README.md`

**Interfaces:**
- Consumes: backend endpoints and DTOs defined in Tasks 1–3; `NEXT_PUBLIC_API_URL=http://localhost:4000` is the browser API base URL for the local demo.
- Produces: a minimal usable flow: logged-out home with login/register links and username search after login; registration; login; current account with profile/preferences and logout; search result to public profile.
- `apiFetch<T>(path: string, options?: RequestInit): Promise<T>` is a browser-only client used from Client Components; it uses `credentials: 'include'`, JSON content type where needed, and the configured API base URL. It obtains a CSRF token from `GET /auth/csrf` before unsafe requests, retains it only in module memory, sends `X-CSRF-Token`, and refreshes it after login/logout. It never reads or writes browser storage for JWTs. App Router pages that need API data render Client Component children; do not call this browser client from a Server Component.
- Treat frontend auth state as a user experience aid only; every protected action remains authorized by the API. Use React text escaping, render server data as text, and do not use `dangerouslySetInnerHTML`.
- Show safe, actionable validation and API error messages; do not display raw server stack or database messages. Keep layout usable on mobile and desktop; no chat interface is included in this phase.

- [ ] **Step 1: Define frontend types and API client.** Implement typed request/response shapes, credentialed requests, in-memory CSRF token acquisition/refresh, and common error parsing; add focused tests only if the existing frontend already has a test runner, otherwise verify these flows through the manual smoke test in Task 5.
- [ ] **Step 2: Implement login and registration forms.** Include client-side required/minimum checks for usability while relying on backend validation as authority; show generic login failure.
- [ ] **Step 3: Implement account and preferences screen and theme provider.** Load `/auth/me`, update name/theme/notifications with CSRF-protected PATCH, and log out with a fresh token lifecycle. Wrap the app in a client `ThemeProvider` that loads the current user's theme, sets `document.documentElement.dataset.theme`, updates immediately after a preference change, and falls back to light for logged-out users. Verify the selected theme applies across routes and remains after reload.
- [ ] **Step 4: Implement username search and profile screen.** Debounce or submit on demand; display only fields returned by the public API and link search results to `/users/[username]`.
- [ ] **Step 5: Set document metadata and style the screens.** Replace starter title/language metadata and provide readable responsive forms and loading/error/empty states without adding a component framework.
- [ ] **Step 6: Run `cd frontend; npm run lint` and `cd frontend; npm run build`.** Expected: lint reports no errors and the production build exits 0.
- [ ] **Step 7: Commit Task 4 changes** after staging only Phase 2 frontend screens, client, styles, and docs.

### Task 5: Verify the complete Phase 2 flow and document operation

**Files:**
- Modify: `messenger-backend/test/auth.e2e-spec.ts`, `messenger-backend/test/users.e2e-spec.ts`, `messenger-backend/test/app.e2e-spec.ts`
- Modify: `README.md`, `messenger-backend/README.md`, `frontend/README.md`, root `.env.example`, `messenger-backend/.env.example`, `docker-compose.yml` as needed

**Interfaces:**
- Consumes: completed API and UI from Tasks 1–4, Phase 1 standardized error responses, and a disposable Compose environment.
- Produces: reproducible localhost-only instructions and evidence that registration, auth, profile/settings, and user search work end to end.
- Document exact environment keys and cookie behavior: `AUTH_COOKIE_SECURE=false` for the current local HTTP demo; set it true only when HTTPS is actually used; keep `JWT_SECRET` and `CSRF_SECRET` distinct and secret; use `FRONTEND_ORIGIN=http://localhost:3000` and `NEXT_PUBLIC_API_URL=http://localhost:4000` in the browser on the same host.
- Document endpoint response shapes, CSRF acquisition/header flow, user-data visibility, and how Prisma migrations track schema changes. Explain that after the demo dataset and schema are stable, export a full custom-format database dump with `pg_dump -Fc`; on the presentation computer, restore it with `pg_restore` into a fresh database before starting the backend. Use the matching project version; if the app version is newer, backend startup applies migrations absent from the restored migration history. The dump transfers a database state, while Prisma migrations remain the source of schema history and updates. Record the one-hour stateless JWT limitation: logout deletes the browser cookie, while a copied JWT can remain valid until its expiry.

- [ ] **Step 1: Complete cross-boundary e2e tests.** Verify registration and login CSRF, generic invalid credentials, cookie flags, authenticated `/auth/me`, profile search and update authorization, logout, and that response payloads never contain password/hash/token or another user's email. Also verify CSRF rejection without a token and acceptance with a valid token on existing cookie-authenticated `POST /chat`, `POST /chat/:chatId/read`, and `POST /messages` routes.
- [ ] **Step 2: Run backend checks.** Run `cd messenger-backend; npm test -- --runInBand`, `cd messenger-backend; npm run test:e2e -- --runInBand`, `cd messenger-backend; npx eslint "{src,apps,libs,test}/**/*.ts"`, and `cd messenger-backend; npm run build`. Use `npx eslint`, not the backend `npm run lint` script, because that script includes `--fix` and would rewrite files during a check. Expected: all suites pass, lint reports no errors, and build exits 0.
- [ ] **Step 3: Run frontend checks.** Run `cd frontend; npm run lint` and `cd frontend; npm run build`. Expected: both exit 0.
- [ ] **Step 4: Verify Compose and localhost smoke flow.** Run `docker compose config --quiet` (or add `--env-file .env.example` for read-only config validation when root `.env` is absent); confirm both published app ports bind to `127.0.0.1`. If the regular stack is running, stop it with `docker compose stop`, preserving its volumes. Start the isolated project with `docker compose -p swiftalk-phase2-test up --build -d`. Open `http://localhost:3000` on the same host, use normal and private browser windows to register two test users, sign in/out, search by username, open a profile, and update preferences. Confirm the selected theme is visible after page reload, cookies are HttpOnly, and the browser never stores JWT in local/session storage. Stop the isolated project's containers without deleting volumes before restarting the regular stack if it was stopped; preserve both projects' volumes.
- [ ] **Step 5: Update setup and security notes** in the README files and environment example; do not publish the service.
- [ ] **Step 6: Review the final diff and commit the Phase 2 integration/docs changes** after staging only Phase 2-owned files and hunks; preserve all pre-existing work.

## Recovery Notes

- If Phase 1 is not complete or its config/error contracts differ, stop before implementation and revise this plan against the accepted Phase 1 result.
- If Task 0 finds Phase 0 drift that cannot be repaired by the listed targeted local-only changes, preserve existing volumes and stop to update the Phase 2 scope; do not rerun Phase 0 or replace the stack from scratch.
- If migration validation fails, do not edit an already-applied migration or reset a database with needed data; create a corrective forward migration and retest on a disposable copy.
- If CSRF middleware is incompatible with the installed Express/Nest adapter, stop and check the library's supported API before substituting another vetted implementation; do not bypass CSRF on cookie-authenticated mutations.
- If an auth-cookie configuration prevents the local demo from working, confirm the browser uses `localhost` for both frontend and API; keep `Secure` enabled only for HTTPS and preserve HttpOnly, SameSite, exact Origin, and CSRF checks.
- If frontend integration exposes a contract mismatch, update the API client and endpoint contract together and rerun the relevant e2e and frontend checks.

## Security References

- NestJS CSRF protection and version guidance: https://docs.nestjs.com/security/csrf
- NestJS cookie parsing guidance: https://docs.nestjs.com/techniques/cookies
- `csrf-csrf` token middleware API and configuration: https://github.com/Psifi-Solutions/csrf-csrf
- Project-specific security review guidance: `C:/Users/romon/.codex/skills/security-best-practices/references/javascript-express-web-server-security.md`, `javascript-typescript-nextjs-web-server-security.md`, and `javascript-typescript-react-web-frontend-security.md`.
