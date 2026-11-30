# Phase 8 Redis Adapter and Multi-Instance Realtime Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Demonstrate that chat and presence events reach clients connected to either of two backend instances through a Redis Socket.IO Adapter.

**Architecture:** Add an opt-in Socket.IO Redis Adapter configured with dedicated Redis publisher/subscriber clients. Keep the regular single-instance Compose stack on its current in-memory adapter; add a local Phase 8 profile with two backend instances and a WebSocket-only reverse-proxy route, while ordinary HTTP and photo storage continue to use the primary backend. Verify cross-instance message, read, typing, and presence events, and document adapter and transport limitations.

**Tech Stack:** NestJS 11, TypeScript, Socket.IO 4.8.3, `@socket.io/redis-adapter` 8.3.0, node-redis 5.x, Redis 7, PostgreSQL 16, Next.js 16 App Router, Jest, Supertest, Docker Compose, Nginx.

**Spec:** `docs/SWIFTALK-MVP-ROADMAP.md`, sections “Фаза 8. Research Extension: масштабирование real-time”, “Фаза 9. Тестирование и стабилизация”, and “Фаза 10. Исследование и отчёт”. Depends on completed phases 3–7, especially phase 4 Socket.IO contracts, phase 5 Redis Presence, and phase 7’s local-only photo volume.

## Global Constraints

- Complete phases 3–7 first. At implementation start inspect their actual code, Compose files, environment validation, Socket.IO transport configuration, and diffs; reconcile this plan to the accepted interfaces without recreating or overwriting earlier work.
- Phase 8 is an opt-in Research Extension and must not block MVP Core/Extended readiness. Limit it to two backend instances, Redis Adapter fan-out, shared Redis-backed presence, a local test proxy, and architecture notes. Do not add Redis Streams, another message broker, persistent Socket.IO recovery, auto-scaling, production deployment, or the Phase 10 SSE/long-polling benchmark.
- Keep the ordinary single-instance Compose startup and Socket.IO transport behavior unchanged. Enable the Redis Adapter and WebSocket-only mode only in the explicit Phase 8 profile; do not silently fall back to the in-memory adapter when Redis mode is requested.
- Both backend instances use the existing PostgreSQL database and Redis Presence implementation. The Adapter uses a dedicated publisher/subscriber client pair per instance, created from the existing `REDIS_URL`; keep the Presence command client separate and do not publish Redis ports.
- Give the adapter an explicit channel prefix `swifttalk:socket.io`. Override it with a distinct `swifttalk:phase8:test` prefix for E2E. Redis logical DB numbers do not isolate Pub/Sub channels; all nodes within one deployment must use the same prefix, and test and demo deployments must use different prefixes.
- Route only `/socket.io/` through the Phase 8 proxy. Keep REST calls, including photo upload/read, on the primary backend; only that backend mounts the phase 7 `uploads_data` volume. Do not claim that local image storage is shared between backend instances.
- Use WebSocket-only transport in the multi-instance profile so a Socket.IO session stays on one upgraded connection without polling affinity. Document that this removes HTTP long-polling fallback; a deployment that retains polling must configure sticky sessions. Do not change the default transport in the normal single-instance app.
- Keep the proxy, both backend instances, Redis, and PostgreSQL on the internal Compose network. Any host-published ports must bind to `127.0.0.1`; the E2E services publish no ports.
- Redis Adapter Pub/Sub is transient: Redis outage can stop cross-instance fan-out while local-node delivery remains possible. After reconnect, clients repair missed messages from persisted HTTP history; do not describe Pub/Sub as durable delivery or connection-state recovery.
- Use dedicated PostgreSQL database `swiftalk_phase8_test` and Redis logical DB 4 for E2E. Clean only test-owned rows and Presence keys; never flush Redis, drop/reset a database, or remove a Docker volume.
- Preserve unrelated worktree changes; stage only Phase 8-owned changes after reviewing the staged diff.

## Review Focus

- A message is sent on backend A while its recipient is connected to backend B: deliver exactly one event after persistence; cover cross-instance delivery in Task 3.
- A client disconnects while an event is broadcast: do not claim that Redis Pub/Sub replays it; HTTP history restores the one persisted message on reconnect; cover this in Task 3.
- Redis is unavailable while clients are connected to different instances: cross-instance delivery is not guaranteed, persisted history remains authoritative, and Redis recovery restores future fan-out without replaying missed events; document and exercise the bounded outage flow in Task 5.
- A load-balanced client uses polling against two instances without affinity: this mode is unsupported; the Phase 8 profile forces WebSocket-only and the normal single-instance default remains unchanged; cover Compose/client configuration in Tasks 2 and 5.
- Presence is established on one instance and observed on the other, including multiple sockets for one user: online remains until the last socket expires or disconnects; cover cross-instance transitions in Task 4 using the existing phase 5 lease contract.

---

## Prerequisites

- Phase 4 supplies cookie-authenticated Socket.IO connections, validated chat events, room membership checks, message ACK/history recovery, and the existing realtime service.
- Phase 5 supplies Redis Presence with connection leases and transition events. Presence is already shared through Redis; Phase 8 verifies it across actual instances and does not redesign its lease protocol.
- Phase 6 supplies `typing_start`, `typing_stop`, and `messages_read`; phase 7 routes image HTTP requests to the primary backend and persists files in its named Docker volume.
- The current `main.ts` creates the Nest application before listening, and `ChatGateway` owns the server registration. Reconcile adapter setup with the completed Nest/WebSocket implementation before editing; do not move authentication or room authorization into Redis.
- The completed phase 5 Dockerfile provides a test dependency target and `docker-compose.phase4-test.yml` provides the internal test-runner conventions. Reuse those patterns while keeping the Phase 8 DB, Redis DB, and adapter channel prefix isolated.

## Contracts

- `SOCKET_IO_ADAPTER` is `memory` by default or `redis`; `redis` mode must connect its pub/sub clients before the HTTP server accepts traffic and must fail startup if adapter setup fails. `memory` mode creates no Adapter clients.
- `SOCKET_IO_ADAPTER_KEY` defaults to `swifttalk:socket.io`; both nodes in one deployment use the same value. The Phase 8 E2E Compose overlay sets it to `swifttalk:phase8:test`.
- The Redis Adapter is installed as the direct backend dependency `@socket.io/redis-adapter@8.3.0`; preserve the existing `socket.io` and `redis` versions. The adapter has no connection-state recovery support, so phase 4 history recovery remains authoritative.
- The Phase 8 local endpoint exposes the existing frontend at `http://localhost:3000`, REST API at `http://localhost:4000`, and WebSocket proxy at `http://localhost:4001`; only `/socket.io/` is proxied to the two instances.
- Frontend configuration adds optional `NEXT_PUBLIC_SOCKET_URL` (default to `NEXT_PUBLIC_API_URL`) and `NEXT_PUBLIC_SOCKET_TRANSPORT=websocket` only in the Phase 8 profile. The provider continues to use cookie credentials and the exact configured frontend Origin; it sends no JWT in a query or Socket.IO auth payload.
- Every backend node continues to authorize handshake, chat membership, and event payloads independently. The Adapter forwards only already-authorized broadcasts; it is not an authorization mechanism.
- Phase 8 E2E uses `PHASE8_TEST_DATABASE_URL`, database `swiftalk_phase8_test`, Redis URL `redis://redis:6379/4`, and `SOCKET_IO_ADAPTER_KEY=swifttalk:phase8:test`. The test runner connects separately to backend A and B over the private Compose network.

## File Map

- New `messenger-backend/src/realtime/redis-io.adapter.ts`, test: manages the optional Redis Adapter's publisher/subscriber clients and Socket.IO lifecycle.
- `messenger-backend/src/main.ts`, `src/config/env.validation.ts`, `src/config/env.validation.spec.ts`: opt-in adapter boot, validated config defaults, and startup failure behavior.
- `messenger-backend/package.json`, `messenger-backend/package-lock.json`, `.env.example`, `messenger-backend/.env.example`: pinned adapter dependency and local configuration documentation.
- New `docker-compose.phase8.yml`, `docker/phase8/nginx.conf`: opt-in second backend and WebSocket-only round-robin proxy; primary backend remains the sole API/photo-storage endpoint.
- New `docker-compose.phase8-test.yml`, `messenger-backend/test/phase8-multi-instance.e2e-spec.ts`: guarded test-only two-node Compose environment and cross-node message/presence coverage.
- `frontend/lib/realtime.ts`, `frontend/components/realtime-provider.tsx`, `frontend/Dockerfile`, `docker-compose.yml` only if needed by the accepted phase 5 implementation: optional socket URL and WebSocket-only profile configuration; normal mode stays unchanged.
- `README.md`, `messenger-backend/README.md`, `frontend/README.md`, new `docs/research/phase-8-multi-instance.md`: run instructions, architecture evidence, Redis outage and transport limitations, and observations to carry into the Phase 10 report.

## Tasks

### Task 1: Add an opt-in Socket.IO Redis Adapter

**Files:**
- Create/test: `messenger-backend/src/realtime/redis-io.adapter.ts`, `src/realtime/redis-io.adapter.spec.ts`
- Modify/test: `messenger-backend/src/main.ts`, `src/config/env.validation.ts`, `src/config/env.validation.spec.ts`
- Modify: `messenger-backend/package.json`, `messenger-backend/package-lock.json`, `.env.example`, `messenger-backend/.env.example`

**Interfaces:**
- Produces: validated `SOCKET_IO_ADAPTER: 'memory' | 'redis'` and `SOCKET_IO_ADAPTER_KEY: string` config values; defaults are `memory` and `swifttalk:socket.io`.
- Produces: `RedisIoAdapter(app: INestApplication, config: ConfigService)`, `connectToRedis(): Promise<void>`, idempotent `closeClients(): Promise<void>` for failed bootstrap cleanup, `createIOServer(port: number, options?: ServerOptions): Server`, and an override `close(server: Server): Promise<void>` that closes the Socket.IO server and always closes both Redis clients. `createIOServer()` installs `createAdapter(pubClient, subClient)` with the configured channel key.

- [ ] **Step 1: Add env validation tests** named `defaults_socket_io_adapter_to_memory`, `accepts_redis_adapter_mode_and_channel_key`, `rejects_unknown_adapter_mode`, and `rejects_empty_adapter_key`; assert existing env fixtures remain valid without the new optional values.
- [ ] **Step 2: Add adapter lifecycle tests** named `memory_mode_does_not_create_redis_clients`, `connects_dedicated_pub_sub_clients_before_server_creation`, `fails_after_initial_connect_deadline_without_silent_memory_fallback`, `closes_both_clients_idempotently`, `closes_clients_even_if_socket_server_close_fails`, and `uses_configured_pub_sub_channel_key`.
- [ ] **Step 3: Install the pinned dependency** from `messenger-backend`: run `npm install @socket.io/redis-adapter@8.3.0`; preserve the existing `socket.io` and `redis` dependency versions.
- [ ] **Step 4: Run the focused tests before implementation** with `cd messenger-backend; npm test -- --runInBand redis-io.adapter.spec.ts env.validation.spec.ts`; expected: the new config and adapter contracts fail because the new configuration and adapter are not implemented yet.
- [ ] **Step 5: Implement the Nest `IoAdapter` wrapper** in `src/realtime/redis-io.adapter.ts`. Create a publisher and duplicate subscriber using `REDIS_URL`, with `connectTimeout: 2_000`, the existing capped reconnect delay `Math.min(100 * 2 ** retries, 2_000)`, and a `5_000` ms initial-connect deadline. Attach sanitized error listeners, close both clients after partial initialization failure, make `closeClients()` idempotent, and override `close(server)` to call the base close then always close both Redis clients.
- [ ] **Step 6: Add opt-in bootstrap wiring** in `main.ts`: in `redis` mode, connect both clients, call `app.useWebSocketAdapter(...)`, and enable Nest shutdown hooks before `app.listen`; on any later bootstrap failure, close the Nest app and call idempotent `closeClients()` before exiting through the existing safe startup failure path. In `memory` mode, retain Nest's existing adapter and create no extra clients.
- [ ] **Step 7: Verify adapter and config tests/build** with `cd messenger-backend; npm test -- --runInBand redis-io.adapter.spec.ts env.validation.spec.ts`; `cd messenger-backend; npm run build`; expected: both modes compile, and a requested Redis mode never silently uses local-only broadcasts.

### Task 2: Add a local two-instance WebSocket profile

**Files:**
- Create: `docker-compose.phase8.yml`, `docker/phase8/nginx.conf`
- Modify: `docker-compose.yml` only for optional frontend socket build/runtime args if the phase 5 implementation requires it
- Modify: `frontend/lib/realtime.ts`, `frontend/components/realtime-provider.tsx`, `frontend/Dockerfile` only if the phase 5 provider lacks the optional URL/transport configuration

**Interfaces:**
- Produces: primary `backend` plus `backend-b`, both configured with `SOCKET_IO_ADAPTER=redis` and the same `REDIS_URL` and `SOCKET_IO_ADAPTER_KEY`.
- Produces: frontend socket URL `http://localhost:4001` and WebSocket-only transport in the Phase 8 profile; ordinary HTTP API remains `http://localhost:4000`.

- [ ] **Step 1: Add optional socket URL/transport settings** to the accepted phase 5 provider. Default the socket URL to `NEXT_PUBLIC_API_URL`; retain the existing transport behavior by default; in the Phase 8 profile pass `transports: ['websocket']` while preserving `withCredentials: true` and cookie-only authentication.
- [ ] **Step 2: Configure the local Phase 8 Compose overlay** with the primary `backend` and `backend-b` under profile `phase8`. Give B the same image, network, database, Redis URL, frontend Origin, JWT/CSRF secrets, and adapter key as the primary. Wait for the primary health check/migrations before starting B; override B's command to run `node dist/main` without applying migrations a second time, and give B the same `/health/ready` health check. Do not mount `uploads_data` on B.
- [ ] **Step 3: Configure Nginx** in `docker/phase8/nginx.conf`, mounted as `/etc/nginx/conf.d/default.conf`, to proxy only `/socket.io/` to primary and `backend-b` with WebSocket Upgrade headers, HTTP/1.1, and a long read timeout; start it only after both backends pass health checks. Use round-robin without affinity because this profile disables polling. Add an access-log format written to `/dev/stdout` that records `$uri`, status, and `$upstream_addr` but omits request query strings and headers; leave the HTTP API and photo routes on the primary backend.
- [ ] **Step 4: Bind only the proxy to `127.0.0.1:4001`** and pass `NEXT_PUBLIC_SOCKET_URL=http://localhost:4001` plus the WebSocket-only setting to the frontend build/runtime configuration. Keep backend B, Redis, and PostgreSQL unpublished.
- [ ] **Step 5: Validate Compose** with `docker compose config` and `docker compose -f docker-compose.yml -f docker-compose.phase8.yml --profile phase8 config`; expected: the default stack has no second instance/proxy, the Phase 8 profile has two Redis-enabled nodes, the proxy binds only localhost, and only the primary mounts photo storage.

### Task 3: Prove cross-instance message and room-event delivery

**Files:**
- Create: `messenger-backend/test/phase8-multi-instance.e2e-spec.ts`
- Create/modify: `docker-compose.phase8-test.yml`
- Modify: `messenger-backend/Dockerfile` only if the completed phase 5 test target cannot run the new suite

**Interfaces:**
- E2E connects one authenticated Socket.IO client to `http://backend-a-test:4000` and another to `http://backend-b-test:4000`, both with WebSocket transport and exact frontend Origin.
- The suite authenticates through per-user cookie agents; it does not import `AppModule` or create in-process Nest apps, and it uses only `swiftalk_phase8_test` plus Redis DB 4.

- [ ] **Step 1: Add the guarded E2E setup**. Require `PHASE8_TEST_DATABASE_URL`, parse and require database name `swiftalk_phase8_test`, require Redis URL path `/4`, adapter mode `redis`, adapter key `swifttalk:phase8:test`, and both backend URLs before making requests. Parse the backend URLs and require `http://backend-a-test:4000` and `http://backend-b-test:4000` exactly so the suite cannot fall back to the retained demo endpoint. Use unique participants, a non-member, and a test-created chat; use separate HTTP cookie agents and pass only each user's matching session cookie and exact `FRONTEND_ORIGIN` through Node Socket.IO `extraHeaders`. Close all test sockets before deleting only test-owned messages, participants, chat, and users; clean only exact phase 5 Presence keys for the unique test users (never Redis-wide cleanup).
- [ ] **Step 2: Add cross-instance cases** named `broadcasts_persisted_message_from_backend_a_to_backend_b`, `broadcasts_read_receipt_across_instances`, `broadcasts_typing_events_across_instances`, and `denies_non_member_room_join_on_either_instance`. Assert one event with the persisted message ID, no duplicate delivery, committed history is authoritative, and unauthorized clients receive no protected room event.
- [ ] **Step 3: Add reconnect recovery case** named `loads_missed_cross_instance_message_from_history_after_reconnect`: disconnect the B client, persist and broadcast one message through A, reconnect B, fetch authorized HTTP history, and assert exactly one copy appears without requiring Adapter replay or automatic resend.
- [ ] **Step 4: Add isolated Compose test services** in `docker-compose.phase8-test.yml`: define `PHASE8_TEST_DATABASE_URL=postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@postgres:5432/swiftalk_phase8_test?schema=public`; set `DATABASE_URL` to that exact URL for both backend nodes and the runner. Define `backend-a-test` and `backend-b-test` separately from the normal/demo backend services, both with `PORT=4000`, `HOST=0.0.0.0`, `FRONTEND_ORIGIN=http://localhost:3000`, `AUTH_COOKIE_SECURE=false`, no host port mappings or photo volume, `REDIS_URL=redis://redis:6379/4`, `SOCKET_IO_ADAPTER=redis`, `SOCKET_IO_ADAPTER_KEY=swifttalk:phase8:test`, and `/health/ready` health checks. Primary runs `npx prisma migrate deploy` before `node dist/main`; B waits for A's health check and starts `node dist/main` without migrating. Build `backend-test` from the established `test` dependency target, publish no ports, and make it depend on both healthy nodes. Set its `PHASE8_TEST_DATABASE_URL` and `DATABASE_URL` to the exact URL above, `REDIS_URL=redis://redis:6379/4`, `SOCKET_IO_ADAPTER=redis`, `SOCKET_IO_ADAPTER_KEY=swifttalk:phase8:test`, `PHASE8_BACKEND_A_URL=http://backend-a-test:4000`, `PHASE8_BACKEND_B_URL=http://backend-b-test:4000`, `FRONTEND_ORIGIN=http://localhost:3000`, and `AUTH_COOKIE_SECURE=false`. Map `PHASE4_TEST_JWT_SECRET` to `JWT_SECRET` and `PHASE4_TEST_CSRF_SECRET` to `CSRF_SECRET` for all three services; require both non-empty values at Compose config time, following the phase 4 contract.
- [ ] **Step 5: Validate the test Compose overlay** with `docker compose -f docker-compose.yml -f docker-compose.phase8-test.yml --profile phase8-test config`; expected: test services publish no host ports or mount `uploads_data`, both nodes use DB `swiftalk_phase8_test`, Redis DB 4, and the isolated adapter key, and `backend-test` retains Jest and `socket.io-client`.
- [ ] **Step 6: Prepare only the phase 8 test database**: start internal PostgreSQL/Redis with `docker compose up -d postgres redis`; check `pg_database` for the exact name `swiftalk_phase8_test`, and run `docker compose exec -T postgres sh -c 'createdb -U "$POSTGRES_USER" swiftalk_phase8_test'` only when absent. If it already exists, verify its name and continue without dropping or recreating it. Start the test overlay with `docker compose -f docker-compose.yml -f docker-compose.phase8-test.yml --profile phase8-test up -d --build postgres redis backend-a-test backend-b-test`; primary applies pending migrations before becoming healthy, then B starts without migrations. Verify both nodes use only the test URL; do not reset databases/volumes or use the demo database.
- [ ] **Step 7: Run the guarded E2E suite** with `docker compose -f docker-compose.yml -f docker-compose.phase8-test.yml --profile phase8-test run --rm backend-test npm run test:e2e -- --runInBand phase8-multi-instance.e2e-spec.ts`; expected: all room broadcasts reach the client on the other node exactly once.
- [ ] **Step 8: Stop only the phase 8 test backend services** with the same Compose files/profile and `stop backend-a-test backend-b-test`; keep PostgreSQL, Redis, and all volumes intact.

### Task 4: Verify shared Redis Presence across backend instances

**Files:**
- Modify/test: `messenger-backend/test/phase8-multi-instance.e2e-spec.ts`
- Modify/test: `messenger-backend/src/realtime/realtime.service.spec.ts` only if the existing event contract lacks required assertions

**Interfaces:**
- Consumes: phase 5 `PresenceService` leases and phase 8 Redis Adapter setup; no new database field, Redis key format, or public presence API.
- Produces: cross-node `user_online` and `user_offline` delivery while aggregate presence remains based on all active socket leases.

- [ ] **Step 1: Add cross-node presence tests** named `broadcasts_presence_transition_from_backend_b_to_backend_a` and `keeps_presence_online_until_last_socket_on_any_node_disconnects`. Connect the observer as an authenticated participant in the same chat; first connect the target user on B and assert the observer on A receives online, then connect a second target socket on A. Assert online arrives once, closing one socket keeps the user online, and closing the last socket delivers offline once with the phase 5 persisted `lastSeenAt` behavior.
- [ ] **Step 2: Rerun the guarded E2E command from Task 3, Step 7** after adding the presence cases; expected: Presence uses Redis shared state and the Adapter forwards transition events, with no additional in-memory per-node user map used as an authority.

### Task 5: Verify the Phase 8 local profile and Redis failure boundary

**Files:**
- Manual verification: Phase 8 local Compose stack with two authenticated browser profiles

**Interfaces:**
- Produces: repeatable two-profile evidence for cross-instance message/presence delivery and a bounded Redis outage observation; default single-instance startup remains available.

- [ ] **Step 1: Start the explicit Phase 8 profile** with `docker compose -f docker-compose.yml -f docker-compose.phase8.yml --profile phase8 up -d --build postgres redis backend backend-b socket-proxy frontend`; confirm both backend health checks pass, only the primary runs migrations, and backend B has no host port or photo volume.
- [ ] **Step 2: Run the browser flow** with two fictional accounts: connect the first profile's chat socket through the WebSocket proxy, then connect the second profile; join the same chat, send a message, read it, and trigger typing. After closing both sockets, inspect the sanitized log with `docker compose -f docker-compose.yml -f docker-compose.phase8.yml --profile phase8 logs socket-proxy` and confirm their handshakes used different upstream addresses; verify each event reaches the other profile and online/offline transitions occur when one then the last socket for a user closes. Confirm the frontend socket uses WebSocket-only while HTTP requests and photos use the primary API.
- [ ] **Step 3: Exercise Redis outage only in the explicit Phase 8 profile** with `docker compose -f docker-compose.yml -f docker-compose.phase8.yml --profile phase8 stop redis`, then restore it with the same command files/profile and `up -d redis`; do not remove its volume. Verify that cross-node fan-out is unavailable while Pub/Sub is down, persisted chat history remains available through the primary HTTP API, and future cross-node events resume after reconnect. Do not assert replay of events emitted during the outage or record unobserved local-node fallback as a test result.
- [ ] **Step 4: Run focused backend checks** with `cd messenger-backend; npm test -- --runInBand redis-io.adapter.spec.ts env.validation.spec.ts realtime.service.spec.ts`; `cd messenger-backend; npm run build`; and `cd messenger-backend; npm exec -- eslint "src/**/*.ts" "test/**/*.ts"`. Omit `--fix` because the existing lint script auto-edits files.
- [ ] **Step 5: Run frontend checks** with `cd frontend; npm run lint` and `cd frontend; npm run build`; expected: default socket behavior still builds and the phase 8 URL/transport variables are accepted.
- [ ] **Step 6: Stop only Phase 8 application services** with `docker compose -f docker-compose.yml -f docker-compose.phase8.yml --profile phase8 stop backend backend-b socket-proxy frontend`; leave PostgreSQL, Redis, and all volumes intact. Start the regular stack with `docker compose up -d --build backend frontend`; confirm it uses the in-memory adapter, the frontend socket defaults to `NEXT_PUBLIC_API_URL` and the pre-phase-8 transport, and a two-profile message still arrives over realtime.

### Task 6: Document the experiment and hand off to Phase 10

**Files:**
- Create: `docs/research/phase-8-multi-instance.md`
- Update: `README.md`, `frontend/README.md`, `messenger-backend/README.md`, `docs/SWIFTALK-MVP-ROADMAP.md`

**Interfaces:**
- Produces: reproducible architecture notes with the profile commands, tested event paths, observed behavior, and transport/adapter limits; no latency benchmark or SSE/long-polling implementation.

- [ ] **Step 1: Record the verified setup and evidence** in `docs/research/phase-8-multi-instance.md`: two-node diagram, Redis Adapter role, exact Compose commands, which HTTP/socket requests go to each node, observed cross-node event results, Presence source of truth, and the Redis outage/reconnect behavior actually observed.
- [ ] **Step 2: Document transport and recovery limitations**: polling requires sticky sessions; this profile uses WebSocket-only and loses polling fallback; Redis Pub/Sub is transient; Redis Adapter does not support connection-state recovery; HTTP history recovers persisted messages; photo files remain on the primary backend volume.
- [ ] **Step 3: Update the README files** with exact start/stop commands and the adapter/transport boundary. Update the roadmap only with the high-level Phase 8 outcome and its non-blocking Research Extension status; keep operational commands in READMEs and transport comparison/latency measurements in Phase 10.
- [ ] **Step 4: Review the Phase 8 diff** against the plan and pre-phase worktree state. Confirm no database migration, Redis key-format change, public Redis/backend port, changed default transport, shared photo-storage assumption, or Phase 10 benchmark was introduced.
- [ ] **Step 5: Commit only Phase 8-owned changes** after checks and review pass; preserve earlier-phase edits in shared Compose, package-lock, and frontend files.

## Completion Criteria

- The opt-in profile runs two backend instances connected to the same PostgreSQL and Redis services, with Redis Adapter enabled on both and no public Redis/backend-B ports.
- A message, read receipt, typing event, and Presence transition originating on one backend are received by an authorized client connected to the other exactly once.
- Aggregate online status stays correct when the same user has active sockets on both instances and becomes offline only after the final socket lease ends.
- Disconnecting a client does not cause the Adapter to replay missed events; authorized persisted history repairs the client view without creating duplicate messages.
- The Phase 8 profile routes only Socket.IO through a localhost-bound WebSocket proxy; REST/photo paths stay on the primary backend. The default single-instance profile and its transport remain unchanged.
- Phase 8 remains optional and does not block MVP Core/Extended completion.
- The Redis outage behavior and sticky-session/WebSocket-only tradeoff are documented from observed tests; no durable-delivery or connection-state-recovery claim is made.
- Backend unit/E2E checks, frontend lint/build, Compose validation, two-profile browser flow, and Phase 8 research notes pass review.

## Recovery

- The adapter is opt-in. If Phase 8 startup or delivery fails, stop the Phase 8 profile and run the regular single-instance stack without changing its database schema or volumes.
- If Adapter Redis connections cannot initialize, fail the Phase 8 backend startup with a sanitized error; do not silently run that instance with local-only delivery.
- If Redis becomes unavailable after startup, local-node delivery may continue but cross-node delivery is not guaranteed. Restore Redis, allow clients to reconnect, and reload persisted message history; do not replay uncertain Socket.IO sends.
- If the two backend nodes use different adapter keys, treat them as separate realtime clusters and correct the shared configuration; do not weaken membership checks or expose Redis to make them communicate.
- If multi-instance polling is needed later, add and test sticky sessions at the load balancer; do not remove the WebSocket-only restriction without affinity.

## References

- [Socket.IO Redis Adapter documentation](https://socket.io/docs/v4/redis-adapter/)
- [Socket.IO multiple nodes and sticky-session guidance](https://socket.io/docs/v4/using-multiple-nodes/)
- [Socket.IO client transport options](https://socket.io/docs/v4/client-options/)
- [`@socket.io/redis-adapter` package](https://www.npmjs.com/package/@socket.io/redis-adapter)
- [Redis Pub/Sub scoping and delivery semantics](https://redis.io/docs/latest/develop/pubsub/)
