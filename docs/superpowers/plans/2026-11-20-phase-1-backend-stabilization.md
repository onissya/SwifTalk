# Phase 1 Backend Stabilization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stabilize the NestJS backend so it starts with validated configuration, reports PostgreSQL and Redis readiness accurately, and handles migrations, messages, direct chats, and HTTP errors predictably.

**Architecture:** NestJS remains the HTTP/WebSocket application. PostgreSQL via Prisma stores persistent data; Redis is connected only for readiness checks in this phase, with presence and the Socket.IO adapter deferred to later phases. As confirmed by the user, this phase standardizes HTTP error responses only; successful response bodies keep their current shapes.

**Tech Stack:** NestJS 11, TypeScript, Prisma 7, PostgreSQL 16, Redis 7, Jest, Docker Compose.

**Spec:** `docs/SWIFTALK-MVP-ROADMAP.md`, section “Фаза 1. Стабилизация backend”.

## Global Constraints

- Run the phase in the local Docker Compose environment on one host; use test accounts and fabricated messages. Do not require LAN access or public deployment.
- Use one `JWT_SECRET` for signing and verification; fail startup when required configuration is missing or invalid.
- Allow credentialed CORS only for the configured frontend origin; do not reflect arbitrary origins.
- Keep DTO validation strict: reject unknown properties and transform only declared query/body fields.
- Never return stack traces, Prisma metadata, connection strings, or secrets in HTTP responses.
- Keep successful endpoint response bodies compatible with the current frontend.
- Apply “единый формат ответов API” to error responses only, per the user's clarification; do not add a success envelope in this phase.
- Bound message page size at 100 and use a deterministic order: `createdAt DESC, id DESC`.
- Commit message creation, sender read-marker advancement, and `lastMessageAt` update in one database transaction; emit realtime only after commit.
- Enforce one direct chat per unordered user pair at the database level.
- Do not edit migrations that may already have been applied; use forward migrations. Test migrations on a disposable database, never reset a database containing needed data.
- Preserve all pre-existing uncommitted work. Do not commit files or hunks that are outside this phase.
- Run commands prefixed with `cd messenger-backend;` separately from the repository root; commands without that prefix run from the repository root.

## Review Focus

- Missing/invalid environment values, especially `JWT_SECRET`, `DATABASE_URL`, and `REDIS_URL`: startup fails safely or readiness returns 503; test in Task 1 and Task 2.
- Malformed and untrusted HTTP origins/DTO properties: reject or omit CORS permission and reject unexpected properties; test in Task 1.
- PostgreSQL or Redis going unavailable after startup: liveness stays available and readiness returns 503 without leaking the failure detail; test in Task 2.
- Message cursor is unknown, belongs to another chat, or shares a timestamp with neighboring messages: reject invalid cursors and return a stable page; test in Task 3.
- Concurrent direct-chat requests or pre-existing duplicate pairs: keep one canonical chat or stop migration with an actionable diagnostic without deleting rows; test in Task 4.

## File Map

- `messenger-backend/src/app.module.ts`, `src/main.ts`, `src/configure-app.ts`, `src/prisma.service.ts`, `src/auth/jwt.strategy.ts`: configuration, app-wide validation/CORS, startup lifecycle, and consistent JWT verification.
- `messenger-backend/src/config/env.validation.ts`: exact parsing and validation for required environment values.
- `messenger-backend/src/redis/*`, `src/health/*`, `docker-compose.yml`: Redis client lifecycle and liveness/readiness endpoints.
- `messenger-backend/src/messages/*`, `prisma/schema.prisma`, `prisma/migrations/*`: message transaction, pagination, and schema changes if needed.
- `messenger-backend/src/chat/*`, `prisma/schema.prisma`, `prisma/migrations/*`: duplicate direct-chat rejection and database uniqueness.
- `messenger-backend/src/common/filters/*`, `src/configure-app.ts`, `test/app.e2e-spec.ts`: standard HTTP error contract.
- `messenger-backend/README.md`, root `README.md`, `messenger-backend/.env.example`: setup and API documentation.

Current worktree already contains uncommitted changes to several of these files, including JWT configuration, CORS/DTO validation, migration edits, message/chat services, and tests. At the start of each task, inspect the existing diff and tests, then keep passing work and change only gaps. Do not replace entire files to apply this plan.

## Tasks

### Task 1: Centralize and validate application configuration

**Files:**
- Modify: `messenger-backend/src/app.module.ts`
- Create: `messenger-backend/src/config/env.validation.ts`
- Test: `messenger-backend/src/config/env.validation.spec.ts`
- Modify: `messenger-backend/src/main.ts`
- Modify: `messenger-backend/src/prisma.service.ts`
- Test: `messenger-backend/src/prisma.service.spec.ts`
- Modify: `messenger-backend/src/auth/auth.module.ts`
- Modify: `messenger-backend/src/auth/jwt.strategy.ts`
- Test: `messenger-backend/src/auth/jwt.strategy.spec.ts`
- Modify: `messenger-backend/src/configure-app.ts`
- Test: `messenger-backend/src/configure-app.spec.ts`
- Modify: `messenger-backend/test/app.e2e-spec.ts`
- Create: `messenger-backend/.env.example`
- Update: `messenger-backend/README.md`, `README.md`

**Interfaces:**
- Consumes: current environment variables and Nest module startup; JWT signing/verification consumers.
- Produces: validated `EnvConfig`, global `ConfigService`, and startup that fails nonzero on invalid configuration or PostgreSQL connection failure.
- Required environment keys: `DATABASE_URL`, `JWT_SECRET`, `REDIS_URL`, `FRONTEND_ORIGIN`; `HOST` and `PORT` have documented local defaults.
- Export `interface EnvConfig { DATABASE_URL: string; JWT_SECRET: string; REDIS_URL: string; FRONTEND_ORIGIN: string; HOST: string; PORT: number }`; defaults are `HOST=0.0.0.0` and `PORT=4000`, matching current local/container behavior. Reject a supplied port outside `1..65535`.
- `validateEnv(config: Record<string, unknown>): EnvConfig` requires non-empty strings for the four required values; `DATABASE_URL` must parse as `postgres:`/`postgresql:` with host and database, `REDIS_URL` as `redis:`/`rediss:` with host, and `FRONTEND_ORIGIN` as a pathless `http:`/`https:` origin without credentials/query/fragment. It returns typed/normalized values or throws a message naming invalid keys without echoing values.
- `ConfigModule.forRoot({ isGlobal: true, validate: validateEnv })` is imported once by `AppModule`; all modules use the same `ConfigService`.
- `main.ts` reads `HOST` and numeric `PORT` through `ConfigService`, using the documented defaults.
- Both `JwtModule` signing and `JwtStrategy` verification read `JWT_SECRET` from `ConfigService.getOrThrow<string>('JWT_SECRET')`; neither reads `process.env` directly.
- `PrismaService.onModuleInit(): Promise<void>` propagates connection failure instead of logging and continuing as if startup succeeded.
- `NestFactory.create(AppModule, { abortOnError: false })` lets `main.ts` catch startup failures; it closes a created app when possible, logs only a generic startup failure, and exits nonzero without printing raw database/configuration errors.
- `type OriginCallback = (error: Error | null, allow?: boolean) => void`.
- `allowConfiguredOrigin(frontendOrigin: string): (origin: string | undefined, callback: OriginCallback) => void` allows requests with no `Origin` header and exact matches only.
- `configureApp(app: INestApplication, frontendOrigin: string): void` retains strict DTO validation and uses the validated origin passed from `ConfigService` rather than reading raw environment state.

- [ ] **Step 1: Add failing configuration/startup tests.** In `env.validation.spec.ts`, use a table test `rejects_each_missing_required_key` for `DATABASE_URL`, `JWT_SECRET`, `REDIS_URL`, and `FRONTEND_ORIGIN`; also test invalid PostgreSQL/Redis URLs, invalid frontend origin, and `PORT` outside `1..65535`. Assert errors name keys but do not echo supplied values. In `configure-app.spec.ts`, test configured origin allowed, hostile origin denied, and no-Origin request allowed using an explicitly supplied validated origin. In `jwt.strategy.spec.ts`, add `uses_config_service_secret_for_verification`. In `prisma.service.spec.ts`, add `propagates_connect_failure`.
- [ ] **Step 2: Run `cd messenger-backend; npm test -- --runInBand --runTestsByPath env.validation.spec.ts configure-app.spec.ts jwt.strategy.spec.ts prisma.service.spec.ts`.** Confirm the new configuration/JWT/startup tests fail before implementation.
- [ ] **Step 3: Implement `EnvConfig` and `validateEnv(config: Record<string, unknown>): EnvConfig`** in `src/config/env.validation.ts` with the schemes, normalized origin, defaults, and port range defined above.
- [ ] **Step 4: Centralize configuration.** Add `ConfigModule.forRoot({ isGlobal: true, validate: validateEnv })` once in `AppModule`; remove direct `dotenv.config()` from Prisma; inject `ConfigService` into `JwtStrategy` and use `getOrThrow<string>('JWT_SECRET')`, matching `JwtModule`; read host/port/frontend origin from `ConfigService` in `main.ts` and pass the origin to `configureApp`.
- [ ] **Step 5: Fail startup safely on PostgreSQL initialization failure.** In `PrismaService.onModuleInit`, allow `$connect()` failure to propagate. Create Nest with `{ abortOnError: false }`; catch bootstrap rejection, close the app if it was created, log only a generic startup failure, and exit nonzero. Do not log connection URLs, credentials, or raw driver errors.
- [ ] **Step 6: Update e2e test configuration and DTO coverage.** Set fake valid `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, and `FRONTEND_ORIGIN` values before the test module initializes; call `configureApp` with the validated origin from `ConfigService`; send `POST /auth/register` with all required valid DTO fields plus one unknown property and assert HTTP 400 before any Prisma method is invoked.
- [ ] **Step 7: Document the required keys.** Create `.env.example` with placeholder values only and explain local defaults/setup in READMEs.
- [ ] **Step 8: Verify from the repository root.** Run each command in a fresh shell: `cd messenger-backend; npm test -- --runInBand --runTestsByPath env.validation.spec.ts configure-app.spec.ts jwt.strategy.spec.ts prisma.service.spec.ts`; `cd messenger-backend; npm run test:e2e -- --runInBand`; `cd messenger-backend; npm run build`. Expected: tests pass and build exits 0.
- [ ] **Step 9: Review and commit only Task 1-owned changes.** Check the staged diff so pre-existing unrelated edits are excluded.

### Task 2: Add dependency readiness for PostgreSQL and Redis

**Files:**
- Create: `messenger-backend/src/redis/redis.module.ts`
- Create: `messenger-backend/src/redis/redis.service.ts`
- Test: `messenger-backend/src/redis/redis.service.spec.ts`
- Create: `messenger-backend/src/health/health.service.ts`
- Test: `messenger-backend/src/health/health.service.spec.ts`
- Modify: `messenger-backend/src/health/health.module.ts`, `src/health/health.controller.ts`, `src/app.module.ts`
- Modify: `messenger-backend/package.json`, `messenger-backend/package-lock.json`, `docker-compose.yml`
- Update: `messenger-backend/test/app.e2e-spec.ts`, `messenger-backend/README.md`

**Interfaces:**
- Consumes: global `ConfigService`, `PrismaService`, and the Redis connection settings.
- Produces: `RedisService.ping(): Promise<void>`, `HealthService.checkReadiness(): Promise<ReadinessResult>`, `GET /health`, and `GET /health/ready` for later startup/Compose checks.
- `RedisService.ping(): Promise<void>` resolves only after Redis returns `PONG`; Redis client is closed by `onModuleDestroy()`.
- `ReadinessResult` is `{ status: 'ok' | 'error', dependencies: { postgres: 'ok' | 'error', redis: 'ok' | 'error' } }`; `HealthService.checkReadiness(): Promise<ReadinessResult>` checks both dependencies independently.
- `GET /health` remains liveness and returns the current `{ status: 'ok', service: 'messenger-backend' }` body while the HTTP process is alive.
- `HealthController.getReadiness(@Res({ passthrough: true }) response: Response): Promise<ReadinessResult>` sets HTTP 200 when both dependencies answered and HTTP 503 otherwise, returning the result without failure details or addresses.

- [ ] **Step 1: Add failing unit tests.** In `redis.service.spec.ts`, test `PONG`, rejected/timed-out ping, recovery after Redis returns, and client close. In `health.service.spec.ts`, test both dependencies healthy and each dependency failing independently; assert safe dependency statuses.
- [ ] **Step 2: Install the Redis client dependency** with `cd messenger-backend; npm install redis`; keep `package.json` and `package-lock.json` in the Task 2 diff.
- [ ] **Step 3: Run `cd messenger-backend; npm test -- --runInBand --runTestsByPath health.service.spec.ts redis.service.spec.ts`.** Confirm the tests fail on missing services/behavior rather than a missing package.
- [ ] **Step 4: Implement RedisService using the `redis` Node client and `REDIS_URL`.** Connect lazily from `ping()` so a Redis outage does not prevent HTTP liveness from starting; attach an error listener, expose only `ping()` and lifecycle cleanup, and do not log the URL. Bound connection and ping waits to 2 seconds so readiness cannot hang indefinitely.
- [ ] **Step 5: Implement health service/controller.** Check PostgreSQL with Prisma `$queryRaw\`SELECT 1\`` and Redis with `ping()` independently (one rejection must not skip the other); turn either failure into status `error`, without returning exception contents. Set `response.status(200)` for `status: 'ok'` and `response.status(503)` for `status: 'error'` through Express response passthrough; keep the JSON body shape unchanged.
- [ ] **Step 6: Update Compose healthcheck.** Point backend healthcheck at `/health/ready`; retain `depends_on` for healthy PostgreSQL and Redis.
- [ ] **Step 7: Verify unit tests, build, and Compose syntax.** From the repository root, run in fresh shells `cd messenger-backend; npm test -- --runInBand --runTestsByPath health.service.spec.ts redis.service.spec.ts`, `cd messenger-backend; npm run build`, and `docker compose config`; expected: all succeed.
- [ ] **Step 8: Verify integration on a disposable Compose environment.** Set fake valid environment values for the e2e app module; start services, assert `/health` and `/health/ready` return 200; stop Redis, assert `/health` remains 200 and readiness returns 503; restart Redis and assert readiness returns 200.
- [ ] **Step 9: Document endpoints and commit only Task 2-owned changes** after reviewing staged paths.

### Task 3: Stabilize message pagination and message metadata

**Files:**
- Modify: `messenger-backend/src/messages/messages.service.ts`
- Modify: `messenger-backend/src/messages/messages.service.spec.ts`
- Modify: `messenger-backend/src/messages/dto/get-messages-query.dto.ts`
- Inspect/update: `messenger-backend/prisma/schema.prisma`
- Add only if schema changes: `messenger-backend/prisma/migrations/<timestamp>_phase_1_message_metadata/migration.sql`

**Interfaces:**
- Consumes: `PrismaService`, `RealtimeService`, and current numeric query cursor from `GetMessagesQueryDto`.
- Produces: stable page semantics and transactional `lastMessageAt` update through the existing `MessagesService` methods.
- Preserve the current numeric `cursor?: number` query parameter.
- `getChatMessages(currentUserId: number, chatId: number, limit = 20, cursor?: number)` returns at most 100 messages, ordered by `createdAt DESC` then `id DESC`.
- HTTP requests with `limit > 100` continue to fail DTO validation; service-level clamping remains defense in depth for non-HTTP callers.
- Cursor must identify a message in the requested chat; unknown or foreign-chat cursor returns a controlled 400 response.
- Message creation updates the chat’s `lastMessageAt` and sender’s `lastReadMessageId` in the same Prisma transaction; realtime emit occurs after the transaction resolves.

- [ ] **Step 1: Add failing named tests** in `messages.service.spec.ts`: `caps_page_size_at_100` (call service with `limit=150`, assert query uses `take: 100`), `rejects_cursor_from_another_chat`, `rejects_unknown_cursor`, `orders_equal_timestamps_by_id` (assert Prisma receives both order fields), `paginates_equal_timestamps_without_gaps_or_duplicates`, `updates_chat_metadata_in_message_transaction`, `does_not_regress_last_message_at`, and `does_not_emit_when_transaction_fails`.
- [ ] **Step 2: Run `cd messenger-backend; npm test -- --runInBand messages.service.spec.ts`.** Confirm the new assertions fail against current behavior.
- [ ] **Step 3: Implement cursor validation and deterministic ordering.** Keep numeric cursor compatibility; clamp `limit` to `[1, 100]`; fetch/validate the cursor against `chatId`; for a cursor, filter to messages with an earlier `createdAt`, or the same `createdAt` and lower `id`; order by `[{ createdAt: 'desc' }, { id: 'desc' }]`.
- [ ] **Step 4: Update the message transaction.** Use `chat.updateMany` constrained to the chat id and `lastMessageAt IS NULL OR lastMessageAt < createdMessage.createdAt`; set it to the created timestamp in the same transaction as message insert and sender read-marker advancement. This keeps concurrent sends from moving the value backwards. Emit only after successful commit.
- [ ] **Step 5: Verify from the repository root.** Run in fresh shells `cd messenger-backend; npm test -- --runInBand messages.service.spec.ts` and `cd messenger-backend; npm run build`; expected: all named cases pass and build exits 0.
- [ ] **Step 6: If schema changes are needed, add a forward migration and verify it** with `cd messenger-backend; npx prisma migrate deploy` and `cd messenger-backend; npx prisma migrate status` against a disposable empty PostgreSQL database. Commit only Task 3-owned changes after review.

### Task 4: Prevent duplicate direct chats without changing the API contract

**Files:**
- Modify: `messenger-backend/src/chat/chat.service.ts`
- Modify: `messenger-backend/src/chat/chat.service.spec.ts`
- Add integration test: `messenger-backend/test/direct-chat.integration.e2e-spec.ts`
- Modify: `messenger-backend/prisma/schema.prisma`
- Create: `messenger-backend/prisma/migrations/<timestamp>_phase_1_direct_pair_key/migration.sql`
- Update: `messenger-backend/README.md`

**Interfaces:**
- Consumes: `PrismaService` and the current `ChatService.createChat(currentUserId, secondUserId, chatName)` API.
- Produces: nullable unique `Chat.directPairKey` and race-safe duplicate rejection while retaining the existing HTTP 400 behavior.
- `Chat.directPairKey: String? @unique` is `null` for non-direct chats and is `"<lowerUserId>:<higherUserId>"` for a direct chat.
- `createChat(currentUserId, secondUserId, chatName)` retains the current contract: a duplicate pair returns HTTP 400 (`Chat already exists`); otherwise it creates one chat with both participants.
- PostgreSQL uniqueness, not only a preceding `findFirst`, prevents concurrent duplicates. A unique-conflict response maps to the same controlled 400 response as a sequential duplicate.

- [ ] **Step 1: Audit the existing migration diff and deployment history.** Determine whether any modified migration may already be applied; if so, leave its SQL untouched and add only a forward migration for `directPairKey`.
- [ ] **Step 2: Add failing tests** in `chat.service.spec.ts`: `rejects_duplicate_chat_for_reversed_user_pair`, `maps_unique_conflict_to_duplicate_chat_error`, and `rejects_self_chat_without_database_write`.
- [ ] **Step 3: Run `cd messenger-backend; npm test -- --runInBand chat.service.spec.ts`.** Confirm the duplicate/race tests fail before implementation.
- [ ] **Step 4: Add `directPairKey` to Prisma schema** and compute it from sorted participant IDs in `ChatService.createChat`.
- [ ] **Step 5: Add safe migration preflight.** Before any DDL or backfill, detect existing two-participant chats with the same canonical pair; abort with the duplicate chat IDs and make no schema or data changes if any exist. For a clean dataset, add the nullable column, backfill the key, and add a unique constraint; leave chats with participant count other than two at `NULL`.
- [ ] **Step 6: Preserve duplicate-request behavior under races.** Keep the current preflight check and HTTP 400 result; catch Prisma `P2002` only when its target is `directPairKey` and return the same 400 `Chat already exists` error. Rethrow unrelated errors.
- [ ] **Step 7: Verify unit tests and build.** Run `cd messenger-backend; npm test -- --runInBand chat.service.spec.ts` and `cd messenger-backend; npm run build`; expected: tests pass and build exits 0.
- [ ] **Step 8: Add a database-backed concurrency test** `concurrent_create_leaves_one_chat` in `direct-chat.integration.e2e-spec.ts`; require an explicit disposable `DATABASE_URL` and never point this test at the normal local database.
- [ ] **Step 9: Exercise the migration preflight on disposable databases.** On an existing-schema disposable DB, insert two duplicate direct-chat rows, run the new migration and expect it to stop before DDL/backfill, report both IDs, and preserve every row. On a separate empty DB, run all migrations and confirm the constraint is added. With `DATABASE_URL` set to the migrated disposable DB and the other required test environment values set, run `cd messenger-backend; npm run test:e2e -- --runInBand test/direct-chat.integration.e2e-spec.ts`; expect one successful response, one controlled 400 response, one Chat row, and exactly two participant rows.
- [ ] **Step 10: Document the duplicate-data preflight and commit only Task 4-owned changes** after reviewing staged paths.

### Task 5: Standardize HTTP error responses

**Files:**
- Create: `messenger-backend/src/common/filters/api-exception.filter.ts`
- Test: `messenger-backend/src/common/filters/api-exception.filter.spec.ts`
- Modify: `messenger-backend/src/configure-app.ts`, `messenger-backend/test/app.e2e-spec.ts`
- Update: `messenger-backend/README.md`

**Interfaces:**
- Consumes: Nest `HttpException`s and the current successful controller responses.
- Produces: one safe error response shape while leaving successful responses unchanged.
- Error body: `{ statusCode: number, code: string, message: string | string[], path: string, timestamp: string }`; `timestamp` is ISO 8601 UTC and `path` excludes the query string.
- `code` is `HttpStatus[statusCode]` for known Nest HTTP statuses (for example `BAD_REQUEST`, `NOT_FOUND`, `INTERNAL_SERVER_ERROR`) and `HTTP_ERROR` for an unmapped known exception status. Unknown exceptions always return HTTP 500 and `INTERNAL_SERVER_ERROR`.
- Success response bodies and status codes are unchanged.

- [ ] **Step 1: Add failing filter tests** named `formats_http_exception`, `preserves_validation_message_array`, `hides_unknown_exception_details`, `excludes_query_string_from_path`, and `does_not_change_success_response`.
- [ ] **Step 2: Run `cd messenger-backend; npm test -- --runInBand api-exception.filter.spec.ts`.** Confirm the expected standardized fields are missing.
- [ ] **Step 3: Implement and register `ApiExceptionFilter`** globally. Preserve public status codes and developer-authored message strings/arrays from known `HttpException`s; if the exception response is not a string or a message array, use a generic status message. Map unknown exceptions to the generic 500 body. Do not log raw exception messages, stack traces, request bodies, or secrets.
- [ ] **Step 4: Add e2e assertions** for one validation error, one known 404, and the existing health success response.
- [ ] **Step 5: Verify.** Run `cd messenger-backend; npm test -- --runInBand api-exception.filter.spec.ts` and `cd messenger-backend; npm run test:e2e -- --runInBand`; expected: tests pass and success JSON is unchanged.
- [ ] **Step 6: Document the error contract and commit only Task 5-owned changes** after reviewing staged paths.

### Task 6: Run phase acceptance checks

**Files:**
- Inspect: `messenger-backend/prisma/migrations/`, `messenger-backend/prisma/schema.prisma`
- Inspect/update: `docker-compose.yml`, `messenger-backend/README.md`, root `README.md`
- Run: all backend unit/e2e tests, build, lint, migration and smoke checks.

- [ ] **Step 1: Audit migration history before applying it.** Review the current diff for every file in `messenger-backend/prisma/migrations/` against the worktree baseline. If a migration may already be applied in any retained database, do not revise its SQL; add a forward migration instead.
- [ ] **Step 2: Apply all migrations on a new disposable PostgreSQL database.** Run `cd messenger-backend; npx prisma migrate deploy`, `cd messenger-backend; npx prisma migrate status`, and `cd messenger-backend; npx prisma generate`; expected: no pending migrations and generated client matches schema.
- [ ] **Step 3: Run backend checks.** From the repository root, run each command in a fresh shell: `cd messenger-backend; npm run build`; `cd messenger-backend; npm test -- --runInBand`; `cd messenger-backend; npx eslint "{src,apps,libs,test}/**/*.ts"`. Expected: each exits 0.
- [ ] **Step 4: Run all e2e tests with disposable test configuration.** Set `DATABASE_URL` to the migrated phase test database, `REDIS_URL` to the test Redis URL, `JWT_SECRET` to a test-only value, and `FRONTEND_ORIGIN` to `http://localhost:3000`; run `cd messenger-backend; npm run test:e2e -- --runInBand`; expected: all e2e tests pass without connecting to the normal local database.
- [ ] **Step 5: Run `docker compose config`.** Expected: valid Compose configuration and backend readiness healthcheck points to `/health/ready`.
- [ ] **Step 6: Complete the documented local smoke-check** for startup, dependency outage/recovery, safe error response, message metadata/pagination, and duplicate DM creation.
- [ ] **Step 7: Review final diff against roadmap and worktree baseline.** Confirm no secrets, unrelated changes, destructive migration, or unreviewed pre-existing hunks are included. Commit only phase-owned changes after user review.

## Completion Criteria

- Required configuration is validated, JWT uses one secret, and PostgreSQL startup failures are not swallowed.
- Configured CORS and strict DTO validation remain covered by tests.
- `/health` is liveness; `/health/ready` checks PostgreSQL and Redis, returning 503 on dependency failure.
- Migrations deploy cleanly to a new test database and do not silently delete or rewrite existing records.
- HTTP errors follow the documented safe shape; current successful response bodies remain unchanged.
- Message pagination is bounded, cursor-validated, and deterministically ordered; `lastMessageAt` advances transactionally.
- Repeated and concurrent direct-chat creation leaves one canonical chat and preserves the existing duplicate-request HTTP 400 behavior.
- Build, unit tests, e2e tests, lint, Compose validation, migrations, and smoke checks pass.

## Recovery

- Use disposable databases/volumes for migration and integration checks; preserve the user’s existing database and worktree changes.
- If direct-pair preflight finds duplicates, stop before applying the unique constraint; report the conflicting chat IDs and resolve records explicitly before retrying.
- If a forward migration has been applied, fix it with another forward migration; do not edit applied migration history.
- If Redis is unavailable, liveness remains available and readiness reports 503; restore Redis and repeat the readiness check.

## API Contract Decision

The roadmap's “единый формат ответов API” means a common error shape for this phase. Successful HTTP responses keep their current bodies and status codes; the backend and frontend do not introduce a success envelope here.
