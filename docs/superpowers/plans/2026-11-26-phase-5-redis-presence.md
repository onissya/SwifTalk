# Phase 5 Redis Presence Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show accurate online/offline and last-seen status for chat participants, including users with multiple tabs or sockets, using Redis leases and a durable PostgreSQL `lastSeenAt`.

**Architecture:** Redis tracks authenticated socket connections and short-lived heartbeat leases; PostgreSQL stores only the durable `User.lastSeenAt` timestamp. Atomic Redis operations report presence transitions so multiple sockets do not emit duplicate online/offline events. A shared Socket.IO connection lives for the `/chats` route tree, allowing presence on both the chat list and a conversation; chat-room membership is explicitly left when navigating away.

**Tech Stack:** NestJS 11, TypeScript, Socket.IO 4.8.3, node-redis 5.x, Redis 7, Prisma 7, PostgreSQL 16, Next.js 16 App Router, React 19, Jest, Supertest, Docker Compose.

**Spec:** `docs/SWIFTALK-MVP-ROADMAP.md`, sections “Каким должен быть MVP”, “Архитектура / PostgreSQL”, “Архитектура / Redis”, “Фаза 5. Redis Presence”, and “Критерии завершения / MVP Core”. This phase follows `docs/superpowers/plans/2026-11-26-phase-4-realtime-messaging.md`.

## Global Constraints

- An account is online while it has at least one authenticated Socket.IO connection in the `/chats` route tree. A user with multiple tabs stays online until their final connection closes or its heartbeat lease expires.
- Send a presence heartbeat every `PRESENCE_HEARTBEAT_INTERVAL_MS = 15_000`; use `PRESENCE_TTL_MS = 45_000` and `PRESENCE_SWEEP_INTERVAL_MS = 15_000`. Keep the constants in one presence configuration module; do not add a new dependency for scheduling.
- Emit `user_online` only when the user's active-connection count changes from zero to one. Persist `lastSeenAt` and emit `user_offline` only when it changes from one to zero. Send these events only to authenticated users who share a chat with the account; do not broadcast presence globally. Heartbeats do not write PostgreSQL.
- Redis is the source of current online state; PostgreSQL stores only nullable `User.lastSeenAt`. Do not add an `isOnline` database column or persist heartbeat records.
- Presence keys are server-generated from authenticated `socket.data.userId` and `socket.id`. Ignore client-supplied user IDs, socket IDs, TTLs, or timestamps. `presence_heartbeat` has no payload and is rate-limited server-side.
- Use atomic Redis scripts for connection registration, refresh, removal, and expiration cleanup. Use `SCAN`, never `KEYS`; do not flush Redis or reset any Docker volume.
- Batch presence reads for chat peers. If Redis is unavailable, return `status: 'unknown'` with the persisted `lastSeenAt`; do not misreport the peer as offline or disconnect an otherwise authenticated messaging socket.
- Keep existing HTTP response fields and successful message contracts. Add presence fields additively to the peer in `GET /chat/user`; do not expose presence through unauthenticated profile/search routes.
- Preserve phase 2–4 edits and unrelated worktree changes. Inspect staged diffs before commits; stage only phase-owned hunks in shared files.
- Run database-backed tests only against the dedicated `swiftalk_phase5_test` database and Redis logical database 1. Never point tests at the demo database or Redis logical database 0.

## Review Focus

- One of several tabs disconnects while another remains: keep the user online and emit no offline event; cover multi-connection transition tests in Tasks 2–3.
- The final socket closes without a clean disconnect: expire its lease and persist one `lastSeenAt`; cover expiry/sweeper tests in Task 2 and E2E in Task 6. A crash can repeat the notification, so clients reconcile it idempotently.
- Connect, heartbeat, disconnect, and sweep race for the final connection: perform state changes atomically and emit only actual transitions; cover concurrent operations in Task 2.
- A client sends a forged heartbeat or `leave_chat` for another user's room: derive identity from the authenticated socket and only leave that socket's own room; cover gateway tests in Task 3.
- Redis is unavailable during a status read or heartbeat: report presence as unknown, preserve chat messaging, and recover presence on the next successful heartbeat; cover the recovery test in Task 2 and browser flow in Task 7.

---

## Prerequisites

- Complete phase 4 and its acceptance criteria before implementing phase 5. Phase 4 supplies the cookie-authenticated Socket.IO connection, `RealtimeService`, `GET /chat/user`, and chat-view event contracts.
- Inspect the completed phase 4 diff and actual files before coding. Reconcile paths and types with the implementation; do not recreate or overwrite phase 4 work.
- Phase 4 currently scopes its socket to the active conversation view. This phase moves that connection into a persistent `/chats` layout provider so the user remains present while viewing either the chat list or a conversation. Add `leave_chat` so the shared socket stops receiving the previous chat's messages after navigation.
- Limit frontend changes to the online/offline/last-seen indicators needed for the MVP Core; leave broader status and UX work to phase 6. The demo remains a single backend instance on one local computer. Do not add the Socket.IO Redis Adapter, multiple backend instances, or Redis Pub/Sub; those remain in phase 8.

## Contracts

- Presence heartbeat: client emits `presence_heartbeat` with no payload every 15 seconds while the authenticated shared socket is connected. The server derives user and connection IDs from the socket. Ignore heartbeats arriving less than 10 seconds after the previous accepted heartbeat for that socket.
- `user_online`: `{ userId: number }`, emitted to authenticated sockets belonging to users who share a chat with the account, only on offline-to-online transition.
- `user_offline`: `{ userId: number, lastSeenAt: string }`, with an ISO timestamp matching the value just persisted in PostgreSQL; emitted to authenticated chat peers only and only on online-to-offline transition during normal operation. If a process stops between persistence and pending-key cleanup, recovery may emit the same transition again; clients apply it idempotently and reconcile from `GET /chat/user` after reconnect.
- `ChatSummary.peer.presence`: `{ status: 'online' | 'offline' | 'unknown', lastSeenAt: string | null }`. `lastSeenAt` is `null` for users who have never had a completed online session; when online, the UI shows “В сети” and retains the prior timestamp in the payload.
- `leave_chat` request: `{ chatId: number }`; acknowledgement: `{ ok: true, chatId: number }` or the phase 4 safe error acknowledgement. It removes only the sender socket from `chat_${chatId}` and never disconnects the socket.

## File Map

- `messenger-backend/prisma/schema.prisma`, new `messenger-backend/prisma/migrations/20261126120000_phase5_last_seen/migration.sql`: nullable durable `User.lastSeenAt`; additive migration, no default or backfill.
- `messenger-backend/src/redis/redis.service.ts`, `src/redis/redis.service.spec.ts`: reuse one Redis client, expose a bounded command callback that shares lazy connection and timeout handling with `ping`.
- New `messenger-backend/src/realtime/presence.service.ts`, `src/realtime/presence.service.spec.ts`: atomic connection leases, heartbeats, state transitions, status reads, and the expired-connection sweeper.
- New `messenger-backend/src/realtime/presence.constants.ts`: the heartbeat interval, minimum accepted heartbeat interval, lease TTL, and sweeper interval.
- `messenger-backend/src/realtime/realtime.service.ts`, `src/realtime/realtime.service.spec.ts`: emit existing `user_online` / `user_offline` event names; add the persisted ISO `lastSeenAt` to the offline payload.
- `messenger-backend/src/realtime/realtime.module.ts`: import `RedisModule`; register and export `PresenceService` alongside `RealtimeService`.
- `messenger-backend/src/chat/dto/chat-event.dto.ts`: add strict `LeaveChatDto` with the same positive-integer `chatId` validation used for room events.
- `messenger-backend/src/chat/chat.gateway.ts`, `src/chat/chat.gateway.spec.ts`: replace the in-memory online-user map, register/unregister socket leases, accept server-validated heartbeats, and implement `leave_chat`.
- `messenger-backend/src/chat/chat.service.ts`, `src/chat/chat.service.spec.ts`: batch peer presence for authenticated `GET /chat/user` summaries without changing existing fields or exposing private user data.
- `frontend/app/chats/layout.tsx` (new), `frontend/components/realtime-provider.tsx` (new), `frontend/lib/realtime.ts`, `frontend/lib/api.ts`, `frontend/lib/types.ts`: shared authenticated socket lifecycle, typed presence events, and presence types.
- `frontend/components/chat-list.tsx`, `frontend/components/chat-view.tsx`, `frontend/components/profile-modal.tsx`: show peer online/offline/last-seen state in chat rows and the active conversation header, and the current authenticated session's online state in the own-profile modal; consume the shared socket and leave/rejoin rooms on route changes and reconnect.
- New `messenger-backend/test/presence.e2e-spec.ts`: guarded end-to-end presence tests using the dedicated PostgreSQL and Redis test databases.
- `messenger-backend/Dockerfile`: add a test image target that retains dev dependencies for Jest and `socket.io-client`, without changing the production runtime image.
- `messenger-backend/test/auth-users.e2e-spec.ts`: require the explicit phase test database URL and load `AppModule` only after validating that it targets `swiftalk_phase5_test`.
- `docker-compose.phase4-test.yml`: point all phase test database URLs at `swiftalk_phase5_test`, select the Dockerfile test target, and set `REDIS_URL=redis://redis:6379/1`; publish no additional ports.
- `README.md`, `messenger-backend/README.md`, `frontend/README.md`: document connection-based presence, heartbeat/TTL behavior, event payloads, last-seen persistence, and the single-instance limitation.

## Tasks

### Task 1: Add durable last-seen storage

**Files:**
- Modify: `messenger-backend/prisma/schema.prisma`
- Create: `messenger-backend/prisma/migrations/20261126120000_phase5_last_seen/migration.sql`

**Interfaces:**
- Produces: `User.lastSeenAt: Date | null`; existing users migrate with `null`, and no other user fields or rows change.

- [ ] **Step 1: Add `lastSeenAt DateTime?` to the Prisma `User` model.** Do not add a default, index, online flag, or heartbeat column.
- [ ] **Step 2: Add the additive migration** with `ALTER TABLE "User" ADD COLUMN "lastSeenAt" TIMESTAMP(3);`. Confirm the migration contains no table rewrite, backfill, or destructive statement.
- [ ] **Step 3: Validate the Prisma schema** with `cd messenger-backend; npx prisma validate`; expect a valid schema and no changes to phase 2–4 migration files or existing rows.

### Task 2: Implement Redis connection leases and PresenceService

**Files:**
- Modify/test: `messenger-backend/src/redis/redis.service.ts`, `src/redis/redis.service.spec.ts`
- Create/test: `messenger-backend/src/realtime/presence.service.ts`, `src/realtime/presence.service.spec.ts`
- Create: `messenger-backend/src/realtime/presence.constants.ts`
- Modify: `messenger-backend/src/realtime/realtime.module.ts`

**Interfaces:**
- `RedisService.run<T>(operation: (client: RedisClientType) => Promise<T>): Promise<T>` ensures the existing client is connected and applies the existing 2-second timeout. `ping()` reuses the same connection helper; do not create another Redis client.
- `PresenceSnapshot = { status: 'online' | 'offline' | 'unknown'; lastSeenAt: Date | null }` is the backend type. `PresenceService.registerConnection(userId: number, socketId: string): Promise<void>`; `heartbeat(userId: number, socketId: string): Promise<void>`; `unregisterConnection(userId: number, socketId: string): Promise<void>`; `getStatuses(peers: Array<{ id: number; lastSeenAt: Date | null }>): Promise<Map<number, PresenceSnapshot>>`; `sweepExpiredConnections(): Promise<void>`. `getStatuses` uses the already-authorized peer data for timestamps and one batched Redis `MGET` containing both keys for every unique peer; return `unknown` while an offline timestamp is not yet persisted. The HTTP response serializes `Date` as ISO string, while frontend `PeerPresence` uses `string | null`.
- `RealtimeService.emitUserOnline(userId: number): void`; `emitUserOffline(userId: number, lastSeenAt: string): void`. Offline event payload is `{ userId, lastSeenAt }`.
- Redis keys: sorted set `swifttalk:presence:user:${userId}:connections` maps each socket ID to its last accepted heartbeat time and has no TTL so abandoned connections remain sweepable; string lease `swifttalk:presence:user:${userId}:lease` has a 45-second TTL and represents aggregate online state; string `swifttalk:presence:user:${userId}:pending-offline` holds a final transition timestamp until PostgreSQL persists it.
- The sorted-set expiry cutoff is `Date.now() - PRESENCE_TTL_MS`. Lua scripts prune stale members and atomically return ordered transition results (offline for expired final connections before online for a newly registered connection). A heartbeat for a socket whose earlier Redis registration failed must register/refresh that socket and restore presence. `getStatuses` uses one batched `MGET` for lease and pending-offline keys and maps command failure or a pending offline transition to `unknown`.
- `PresenceService` persists `lastSeenAt` only for an offline transition. For TTL expiry, use the maximum accepted-heartbeat score among the expired sockets; for a clean final disconnect, use the server-side disconnect time. The atomic transition script stores a pending-offline timestamp; sweep retries persistence after PostgreSQL errors, and removes that key only after persistence succeeds. Emit offline only after the PostgreSQL update succeeds; clients reconcile on reconnect because socket events cannot guarantee delivery across process failure.

- [ ] **Step 1: Add RedisService tests** named `connects_lazily_before_command`, `reuses_the_single_client`, `times_out_slow_commands`, and `ping_uses_the_shared_connection`; assert no command creates a second client.
- [ ] **Step 2: Add PresenceService unit tests** named `first_connection_emits_online_once`, `second_connection_does_not_emit_online`, `one_disconnect_keeps_user_online`, `last_disconnect_persists_last_seen_once`, `offline_event_waits_for_last_seen_persistence`, `heartbeat_refreshes_ttl_without_database_write`, `expired_final_connection_emits_offline_once`, `retries_offline_persistence_after_database_failure`, `returns_unknown_while_offline_persistence_pending`, `reconnect_after_expiry_orders_offline_before_online`, `concurrent_register_and_sweep_emit_ordered_transitions`, `heartbeat_recovers_registration_after_redis_returns`, `sweeper_uses_scan_and_never_keys`, `status_read_batches_user_ids`, and `redis_failure_returns_unknown`. Run `cd messenger-backend; npm test -- --runInBand redis.service.spec.ts presence.service.spec.ts`; expected: new presence tests fail before implementation.
- [ ] **Step 3: Add `presence.constants.ts`** with `PRESENCE_HEARTBEAT_INTERVAL_MS = 15_000`, `PRESENCE_HEARTBEAT_MIN_INTERVAL_MS = 10_000`, `PRESENCE_TTL_MS = 45_000`, and `PRESENCE_SWEEP_INTERVAL_MS = 15_000`.
- [ ] **Step 4: Implement the bounded Redis command helper** using the current lazy connection, `connectPromise`, and timeout behavior; run `ping()` through the same helper and preserve `onModuleDestroy()` behavior.
- [ ] **Step 5: Implement atomic Lua scripts** for register/heartbeat, unregister, and expiration pruning over the per-user sorted set and lease key. Register/heartbeat adds or refreshes the socket score and sets the aggregate lease to `1` with `PX 45000`; when the final socket is removed or expires, delete the empty sorted set and lease and set `pending-offline`. Heartbeat must restore a missing member after a transient Redis failure; scripts return transition results only when aggregate presence crosses zero and order stale-offline before new-online when both occur in one operation. Never use `KEYS` or trust a client-supplied timestamp.
- [ ] **Step 6: Implement the sweeper** with `SCAN MATCH swifttalk:presence:user:*:connections COUNT 100` for stale connections and a separate `SCAN MATCH swifttalk:presence:user:*:pending-offline COUNT 100` for retries. Use an unref'd `PRESENCE_SWEEP_INTERVAL_MS` timer and an overlap guard. Stop the timer on module destroy; catch/log sweep errors without crashing the app.
- [ ] **Step 7: Persist and emit transitions** from `PresenceService`; keep online state in Redis, update only `User.lastSeenAt` on offline, and map Redis read failures or an unpersisted `pending-offline` marker to `status: 'unknown'` with the supplied database timestamp. If the PostgreSQL update fails, do not emit `user_offline`; log the failure and retain `pending-offline` for a later sweep. Delete the pending key only if its timestamp still matches the persisted transition, so a newer transition cannot be cleared accidentally.
- [ ] **Step 8: Run** `cd messenger-backend; npm test -- --runInBand redis.service.spec.ts presence.service.spec.ts` and `cd messenger-backend; npm run build`; expect all connection, transition, race, TTL, and persistence assertions to pass.

### Task 3: Replace in-memory presence in the Socket.IO gateway

**Files:**
- Modify/test: `messenger-backend/src/chat/chat.gateway.ts`, `src/chat/chat.gateway.spec.ts`
- Modify/test: `messenger-backend/src/realtime/realtime.service.ts`, `src/realtime/realtime.service.spec.ts`
- Modify: `messenger-backend/src/chat/dto/chat-event.dto.ts` to add `LeaveChatDto`

**Interfaces:**
- Consumes: authenticated `socket.data.userId`, `socket.id`, and `PresenceService` from Task 2.
- Produces: connection registration on `handleConnection`, removal on `handleDisconnect`, `presence_heartbeat` handling, transition-only `user_online` / `user_offline` broadcasts, and `leave_chat` with the contract above.

- [ ] **Step 1: Add gateway and realtime tests** named `registers_authenticated_socket_for_presence`, `ignores_heartbeat_payload_user_id`, `throttles_rapid_presence_heartbeats`, `does_not_disconnect_socket_when_redis_presence_fails`, `leaves_only_the_calling_socket_from_chat_room`, `does_not_emit_presence_for_non_transition`, and `emits_offline_with_persisted_timestamp`. Run `cd messenger-backend; npm test -- --runInBand chat.gateway.spec.ts realtime.service.spec.ts`; expected: the new contract tests fail before implementation.
- [ ] **Step 2: Replace the gateway's in-memory `users` map** with `PresenceService.registerConnection` / `unregisterConnection`; retain authenticated messaging behavior and do not change the cookie/JWT handshake from phase 4.
- [ ] **Step 3: Add `presence_heartbeat`** with no message body. Derive both IDs from authenticated socket state; ignore events arriving less than 10 seconds after the last accepted heartbeat. Redis errors must not disconnect an authenticated socket or stop chat events.
- [ ] **Step 4: Add `leave_chat`** using a strict `LeaveChatDto` and the phase 4 `EventAck<{ chatId: number }>` convention. Call `client.leave('chat_' + chatId)` for this socket only, acknowledge once, and keep the socket connected.
- [ ] **Step 5: Verify** with `cd messenger-backend; npm test -- --runInBand chat.gateway.spec.ts realtime.service.spec.ts presence.service.spec.ts` and `cd messenger-backend; npm run build`; expect one online/offline event per aggregate state transition and no room or message behavior regressions.

### Task 4: Return presence with authenticated chat summaries

**Files:**
- Modify/test: `messenger-backend/src/chat/chat.service.ts`, `src/chat/chat.service.spec.ts`
- Modify: `frontend/lib/types.ts`, `frontend/lib/api.ts`

**Interfaces:**
- `PeerPresence = { status: 'online' | 'offline' | 'unknown'; lastSeenAt: string | null }`.
- Extend `ChatSummary.peer` additively with `presence: PeerPresence`; keep `chatId`, `peer.id`, `peer.username`, `peer.name`, `lastMessage`, `lastMessageAt`, and `unreadMessages` unchanged.

- [ ] **Step 1: Add chat service tests** named `returns_peer_presence_for_chat_list`, `batches_presence_lookup_for_unique_peers`, `returns_unknown_when_redis_is_unavailable`, `keeps_null_last_seen_for_never_online_user`, and `does_not_expose_private_peer_fields`; run `cd messenger-backend; npm test -- --runInBand chat.service.spec.ts` and confirm the new behavior tests fail before implementation.
- [ ] **Step 2: Add `PresenceService.getStatuses(peers)` to `ChatService.getUserChats`** after loading authorized chat participants. Select each peer's `lastSeenAt` internally, batch unique peer snapshots once, and add only `peer.presence` to the response; preserve sorting, unread counts, and existing response fields.
- [ ] **Step 3: Update frontend types and API helpers** to use `PeerPresence`; preserve the existing successful HTTP JSON shape except for the additive peer field.
- [ ] **Step 4: Run** `cd messenger-backend; npm test -- --runInBand chat.service.spec.ts presence.service.spec.ts` and `cd messenger-backend; npm run build`; expect online, offline, unknown, and never-seen summaries to match the contract.

### Task 5: Share the authenticated socket across the chat area

**Files:**
- Modify: `frontend/app/chats/layout.tsx` to add the shared authenticated `RealtimeProvider` around the existing Phase 4 app shell
- Create: `frontend/components/realtime-provider.tsx`
- Modify: `frontend/components/chat-list.tsx`, `frontend/components/chat-view.tsx`, `frontend/lib/realtime.ts`, `frontend/lib/types.ts`, `frontend/lib/api.ts`
- Modify: `frontend/components/profile-modal.tsx`

**Interfaces:**
- `RealtimeProvider` calls `getCurrentUser()` and opens one cookie-credentialed Socket.IO connection per browser tab only after authentication succeeds; it exposes typed `joinChat`, `leaveChat`, `sendMessage`, `readMessages`, and presence subscription APIs to chat components. On a transition event for a listed peer, refetch `getUserChats()` and use its Redis-backed snapshot instead of assuming event order is current; refetch after reconnect as well.
- The provider owns presence heartbeat timing, the `user_online` / `user_offline` map, and reconnect reconciliation. `ChatView` no longer creates or disconnects its own socket.

- [ ] **Step 1: Add the shared provider** under `/chats/layout.tsx`; do not open a socket for unauthenticated users, read cookies in JavaScript, or pass a token in Socket.IO auth/query options.
- [ ] **Step 2: Start heartbeat after `connect`** with one immediate `presence_heartbeat` and a 15-second interval; clear the interval on disconnect/unmount and resume after reconnect.
- [ ] **Step 3: Move chat operations into the provider** and have `ChatView` join its active room, await leaving the previous room before joining another, and rejoin on reconnect. Keep phase 4 message ACK, read receipt, dedupe, and HTTP-history recovery behavior.
- [ ] **Step 4: Listen to presence transition events** by `userId`; when the event concerns a peer in the chat summaries, refetch `getUserChats()` and replace that peer's status from the returned snapshot. This keeps delayed/retried offline events from marking an already-online peer offline. Refetch after reconnect to repair missed transitions.
- [ ] **Step 5: Render peer presence** in chat-list rows and the active conversation header: “В сети” for online, a localized last-seen time for offline with a timestamp, “Не в сети” when no timestamp exists, and a neutral unavailable state for `unknown`. In the own-profile modal, show “В сети” only while the current authenticated shared socket is connected; do not present the user's own persisted `lastSeenAt` as current online status.
- [ ] **Step 6: Run** `cd frontend; npm run lint` and `cd frontend; npm run build`; expect chat routes and profile modal to consume presence without opening another socket, route changes to leave rooms, and history/message delivery to remain intact.

### Task 6: Isolate the E2E environment and verify presence transitions

**Files:**
- Create: `messenger-backend/test/presence.e2e-spec.ts`, guarded by `PHASE5_TEST_DATABASE_URL`
- Modify: `messenger-backend/test/auth-users.e2e-spec.ts` to guard Phase 2 database access before loading `AppModule`
- Modify: `messenger-backend/Dockerfile` to add a test target that retains dev dependencies
- Modify: `docker-compose.phase4-test.yml` for the Phase 5 test database and Redis logical database 1

**Interfaces:**
- E2E uses `swiftalk_phase5_test` and `REDIS_URL=redis://redis:6379/1`; it never flushes Redis or resets/deletes a Docker volume.
- The test runner sets `DATABASE_URL`, `PHASE1_TEST_DATABASE_URL`, `PHASE2_TEST_DATABASE_URL`, `PHASE3_TEST_DATABASE_URL`, `PHASE4_TEST_DATABASE_URL`, and `PHASE5_TEST_DATABASE_URL` to the dedicated phase 5 database so every database-backed E2E suite runs against the same isolated schema.

- [ ] **Step 1: Add presence E2E tests** named `keeps_user_online_until_last_socket_disconnects`, `expires_presence_after_final_heartbeat_stops`, `persists_last_seen_only_after_offline_transition`, `reconnect_restores_online_once`, and `broadcasts_transition_to_authenticated_chat_sockets`. Skip the suite when `PHASE5_TEST_DATABASE_URL` is absent; when set, require database name `swiftalk_phase5_test` and require `REDIS_URL` to select logical DB 1. Assign the guarded URL to `DATABASE_URL` before dynamically importing `AppModule`. Use unique registered users and clean up only their rows and Redis keys. Set the expiry E2E timeout to at least 90 seconds for the 45-second lease plus sweeper interval.
- [ ] **Step 2: Guard the Phase 2 E2E suite** in `auth-users.e2e-spec.ts`: skip it when `PHASE2_TEST_DATABASE_URL` is absent; when set, validate database name `swiftalk_phase5_test`, assign it to `DATABASE_URL`, then dynamically import `AppModule`. Update the test runner to set `PHASE2_TEST_DATABASE_URL` to the same dedicated URL; preserve the suite's existing cleanup of only its unique test users.
- [ ] **Step 3: Update the Compose test runner and Dockerfile target.** Add a Dockerfile `test` target from the full-dependency build stage before production pruning; keep the production runtime target pruned. Set the Compose service's build target to `test`, point `DATABASE_URL`, `PHASE1_TEST_DATABASE_URL`, `PHASE2_TEST_DATABASE_URL`, `PHASE3_TEST_DATABASE_URL`, `PHASE4_TEST_DATABASE_URL`, and `PHASE5_TEST_DATABASE_URL` at `swiftalk_phase5_test`, and set `REDIS_URL=redis://redis:6379/1`. Reuse the existing phase 4 test-only secret variables, require both at Compose config time, and add no host port mappings.
- [ ] **Step 4: Prepare the dedicated test DB** by starting internal PostgreSQL/Redis, creating `swiftalk_phase5_test` once if absent, and running `npx prisma migrate deploy` through the Compose `backend-test` runner. Never point tests at the retained demo database or reset either database/volume.
- [ ] **Step 5: Run backend checks** with `cd messenger-backend; npm test -- --runInBand redis.service.spec.ts presence.service.spec.ts realtime.service.spec.ts chat.gateway.spec.ts chat.service.spec.ts`; `cd messenger-backend; npm run build`; and `cd messenger-backend; npm exec -- eslint "src/**/*.ts" "test/**/*.ts"`. The ESLint command must omit `--fix` because the existing backend lint script auto-edits files.
- [ ] **Step 6: Run guarded E2E tests** with `docker compose --profile phase4-test -f docker-compose.yml -f docker-compose.phase4-test.yml run --rm backend-test npm run test:e2e -- --runInBand`. Expected: all database-backed E2E suites run only against `swiftalk_phase5_test`, and the test image contains Jest and `socket.io-client`.
- [ ] **Step 7: Validate Compose** with `docker compose config` and `docker compose --profile phase4-test -f docker-compose.yml -f docker-compose.phase4-test.yml config`; confirm no Redis ports are published and the test service builds the `test` target.

### Task 7: Verify the local flow and document Phase 5

**Files:**
- Update: `README.md`, `messenger-backend/README.md`, `frontend/README.md`
- Manual verification: local Docker Compose browser flow

**Interfaces:**
- Consumes: completed presence API, browser indicators, and the Phase 5 E2E suite.
- Produces: documented local setup and observed two-user presence behavior; no new runtime API.

- [ ] **Step 1: Start the local app** with `docker compose up -d --build postgres redis backend frontend`. The existing backend startup command runs `prisma migrate deploy`; confirm the additive Phase 5 migration succeeds without resetting the retained demo database or volumes.
- [ ] **Step 2: Run a browser flow** in two browser profiles using local test accounts and fictional messages: open `/chats` as both users and verify both show online; open a conversation in one profile and confirm the other remains online; close one of two tabs and confirm online remains; close the final tab and confirm offline plus a persisted last-seen timestamp; reopen and confirm online returns. Verify route changes leave the previous chat room. Temporarily stop and restart Redis without removing its volume; during the outage verify presence is unknown while messaging sockets stay connected, then verify the next heartbeat restores online presence.
- [ ] **Step 3: Document** the connection-based definition of online, heartbeat/TTL values, `lastSeenAt` behavior, event contracts, and single-instance/no-Adapter limitation.
- [ ] **Step 4: Review the full diff** against the Phase 5 plan and the pre-phase worktree state. Confirm the only database schema change is the nullable `lastSeenAt` migration, existing phase 2–4 behavior and data remain intact, earlier-phase file edits are limited to the explicit test guard/Compose target updates, and no phase 6/8 feature was introduced.
- [ ] **Step 5: Commit only phase 5-owned changes** after reviewing `git diff --cached`; do not stage earlier-phase edits in shared files or lockfiles.

## Completion Criteria

- Redis tracks separate authenticated socket connections and their heartbeat leases; one tab disconnecting does not mark another tab offline.
- Heartbeats refresh Redis TTL only; PostgreSQL `lastSeenAt` changes only when aggregate presence transitions offline.
- Clean disconnect and TTL expiry persist one transition; in normal operation each emits one event, while consumers handle a duplicate after crash recovery idempotently. Stale sockets are swept without `KEYS` or Redis-wide cleanup.
- `GET /chat/user` returns additive peer presence, and online/offline/last-seen state is visible in the chat list and active conversation header.
- The shared authenticated socket remains alive across `/chats` list/detail navigation, leaves old chat rooms, and retains phase 4 messaging/read/reconnect behavior.
- Redis failures do not falsely mark peers offline or disconnect authenticated chat sockets; status is `unknown` until Redis recovers.
- Backend unit/E2E tests, frontend lint/build, Compose validation, migration checks, and two-profile browser flow pass.
- No Redis Adapter, multi-backend deployment, typing indicator, notification feature, or presence data in PostgreSQL beyond `lastSeenAt` is added.

## Recovery

- The `lastSeenAt` migration is additive and nullable; rollback the application code without dropping the column or modifying existing user rows.
- If a heartbeat stops, allow the 45-second Redis lease and sweeper to mark the user offline; do not treat a missing browser heartbeat as proof that the user logged out.
- If Redis is unavailable, return unknown presence and retry on the next heartbeat/reconnect; do not replace Redis state with a process-local map.
- If chat messages arrive from a previously opened room after navigation, verify `leave_chat` ACK and ensure the shared socket leaves only its own room before joining the next one.
- If `lastSeenAt` differs from the displayed time, treat PostgreSQL as authoritative and refresh `GET /chat/user` after the next socket connection.
