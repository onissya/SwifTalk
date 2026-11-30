# Phase 4 Real-Time Messaging Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let participants in a direct chat exchange messages and read receipts in real time through Socket.IO, with safe cookie-based authentication and recovery after reconnects.

**Architecture:** NestJS Socket.IO gateways remain responsible for authenticated room membership and event handling; PostgreSQL remains the source of truth for messages and read markers. The existing HTTP API loads history and reconciles missed messages, while the browser sends through Socket.IO acknowledgements and applies room broadcasts idempotently by message ID. Authenticate the handshake from the existing HttpOnly session cookie, validate the exact configured frontend Origin, and keep this phase on one backend instance without Redis Adapter or Redis Presence.

**Tech Stack:** NestJS 11, TypeScript, Socket.IO server 4.8.3, Socket.IO client 4.8.3, Prisma 7, PostgreSQL 16, Next.js 16 App Router, React 19, Jest, Supertest, Docker Compose.

**Spec:** `docs/SWIFTALK-MVP-ROADMAP.md`, sections “Каким должен быть MVP”, “Границы MVP и уровни готовности / MVP Core”, “Фаза 4. Real-time-сообщения”, and “Критерии завершения / MVP Core”.

## Prerequisites

- Complete phase 3 and meet its completion criteria before implementing phase 4. Phase 3 is currently planned in `docs/superpowers/plans/2026-11-26-phase-3-direct-chats.md`; its `/chats/{chatId}` view, HTTP history, and `ChatMessage` type are inputs to this plan.
- At implementation start, inspect the phase 3 diff and actual files. If paths or interfaces differ from the expected ones below, reconcile this plan with the completed phase 3 implementation before coding; do not recreate or overwrite phase 3 work.
- The current gateway expects `handshake.auth.token`, but the project uses an HttpOnly cookie which JavaScript cannot read. The Socket.IO handshake must authenticate using that cookie; do not expose the JWT to frontend JavaScript, URL query strings, or local/session storage.
- The current gateway already has `join_chat`, `send_message`, and `read_messages`; `MessagesService.createMessage` persists in a transaction and then emits `new_message`. Reuse these paths and close gaps rather than adding a second message persistence/broadcast implementation.

## Global Constraints

- Run the demo locally on one computer through Docker Compose. Keep PostgreSQL and Redis internal to Docker; do not expose the app to the LAN or public internet.
- Keep HTTP authentication on the HttpOnly `swifttalk_session` cookie, with the existing `SameSite=Lax`, configured `Secure` setting, and one-hour JWT lifetime. Do not weaken cookie settings to make Socket.IO connect.
- Send the browser cookie with Socket.IO credentials. The handshake must reject missing or non-matching `Origin` values against `FRONTEND_ORIGIN`, including WebSocket upgrades; CORS configuration alone is not the WebSocket authorization check.
- Verify JWT signature and expiry on every new Socket.IO connection. Disconnect a socket when its JWT expires and disconnect all of a user's active sockets when the authenticated logout endpoint is used.
- Validate chat membership before the phase 4 `join_chat`, `send_message`, or `read_messages` operations. A denied phase 4 operation must not disclose chat/message contents or force-disconnect an otherwise authenticated socket for a recoverable request error. Existing `typing_start`/`typing_stop` backend handlers are legacy, outside this phase's contracts, and must not be added to the frontend client.
- Persist a message and commit the database transaction before acknowledging it or broadcasting `new_message`. Keep the existing `POST /messages` HTTP route and its response contract for compatibility and history recovery.
- Socket event payloads use strict DTO validation. Message text remains plain text and limited to 1–4000 characters; no arbitrary event payload or unbounded client-supplied data is trusted.
- Deduplicate a message received through both the sender acknowledgement and `new_message` broadcast by persisted message `id`. Before sending, retain the newest known message ID. On timeout or an `INTERNAL_SERVER_ERROR` acknowledgement, reconcile HTTP history back to that ID (or the start of history), merge by persisted ID, and do not retry automatically; only offer manual retry if reconciliation finds no plausible persisted match for the pending sender/content.
- Use the single-instance Socket.IO adapter in this phase. Do not implement Redis Adapter, Redis-backed presence, typing indicators, file attachments, or notification sounds here. Existing in-memory online/offline events may remain temporarily, but the frontend must not use them as authoritative presence; phase 5 replaces that behavior.
- Preserve existing phase 2/3 user changes and unrelated worktree changes. Inspect the relevant diff before editing; never reset, overwrite, or stage unrelated changes.
- Before each phase commit, inspect `git diff --cached`; for a package lockfile or other file that already contains earlier-phase edits, stage only phase-owned hunks. If they cannot be isolated safely, defer that commit until the earlier-phase changes are committed or otherwise isolated.
- Use only the dedicated, migrated `swiftalk_phase4_test` PostgreSQL database for database-backed tests. The phase 4 Compose test stack runs under its own project name with separate PostgreSQL/Redis containers and namespaced volumes; never mount, connect to, reset, or clean the demo stack's data.

## Review Focus

- A browser sends a cross-origin or origin-less WebSocket handshake with the user's cookie: reject it before the socket is authenticated; cover with origin/auth unit tests and a browser connection check in Task 5.
- The cookie is absent, malformed, has the wrong signature, or is expired: reject the handshake without returning token details; cover named handshake tests in Task 1.
- A logged-out or expired session keeps an open socket: disconnect all sockets for that user on logout and at token expiry; cover unit tests and the logout/reconnect flow in Tasks 1 and 5.
- A non-participant requests `join_chat`, `send_message`, or `read_messages`: return a safe acknowledgement error and do not join, write, broadcast, or advance a marker; cover gateway tests in Task 2.
- A successful write reaches the client via both acknowledgement and broadcast, or the acknowledgement is lost during disconnect: render one persisted message and recover from history without an automatic duplicate send; cover dedupe and reconnect cases in Tasks 3–5.

## Event Contracts

These contracts are phase 4's browser-facing interfaces. Keep existing event names and request fields; add the explicit acknowledgement behavior. The client owns one socket per active conversation view and disconnects it on route change/unmount, so Socket.IO removes that socket from its rooms without a separate leave event.

- `send_message` request: `{ chatId: number, content: string }`.
- The client waits at most `SOCKET_ACK_TIMEOUT_MS = 10_000` for an event acknowledgement; apply the same bound to `join_chat`, `send_message`, and `read_messages`.
- Shared type: `EventAck<T> = ({ ok: true } & T) | { ok: false, error: { code: 'BAD_REQUEST' | 'FORBIDDEN' | 'NOT_FOUND' | 'INTERNAL_SERVER_ERROR', message: string } }`; error acknowledgements contain no stack/database details. Authentication failures happen before namespace connection and use `connect_error` with `data.code: 'UNAUTHORIZED'` and a generic message, not an event acknowledgement.
- `send_message` success acknowledgement: `{ ok: true, message: ChatMessage }`, sent only after the message transaction commits. Its failure uses `EventAck`'s error branch.
- `new_message` broadcast: the persisted `ChatMessage` shape from phase 3: `{ id, chatId, senderId, content, createdAt }`.
- `join_chat` request: `{ chatId: number }`; success acknowledgement: `{ ok: true, chatId: number }`; failures use the error acknowledgement above. A denied join does not join the room and does not disconnect the whole socket.
- `read_messages` request: `{ chatId: number, lastMessageId: number }`; success acknowledgement: `{ ok: true, chatId: number, lastReadMessageId: number }`; `lastReadMessageId` is the value returned by the persistent participant row, so an older request can never report a backwards marker. Failures use the error acknowledgement above.
- `messages_read` broadcast: `{ chatId: number, userId: number, lastReadMessageId: number }`, where `lastReadMessageId` is the value returned by the persisted participant row after the monotonic update. The success acknowledgement uses the same persisted marker field.
- For a payload rejected by the gateway `ValidationPipe` before handler execution, the gateway returns a generic safe `exception` event `{ code: 'BAD_REQUEST', message: 'Invalid event payload' }`; do not include DTO values, validation internals, or stack details.
- Read status for history is computed from `peerLastReadMessageId` added to each chat summary in `GET /chat/user`; it is the other participant's persisted `lastReadMessageId` or `null`. This is an additive field; do not add a database column.

## File Map

- `messenger-backend/src/chat/chat.gateway.ts`, `src/chat/chat.gateway.spec.ts`, new `src/chat/socket-auth.ts` and `src/chat/socket-auth.spec.ts`: Engine.IO Origin gate, Socket.IO namespace authentication middleware, JWT expiry, room membership, ack handling, and socket expiry.
- `messenger-backend/src/configure-app.ts`: expose a strict `allowValidatedSocketOrigin(req, callback)` validator for Engine.IO `allowRequest`; unlike the existing CORS callback, reject a missing Origin.
- `messenger-backend/src/realtime/realtime.service.ts`, new/updated `src/realtime/realtime.service.spec.ts`: room/user socket routing, `messages_read` payload, and disconnect-all-user-sockets operation.
- `messenger-backend/src/chat/dto/chat-event.dto.ts`, `src/chat/dto/read-messages-event.dto.ts`, and any new DTO: strict client event validation. Reuse `CreateMessageDto` for `send_message`.
- Create `messenger-backend/src/common/filters/ws-exception.filter.ts` and its unit test: map DTO validation failures that occur before `@Ack()` handlers run to the documented safe `exception` event.
- `messenger-backend/src/auth/auth.controller.ts`, `src/auth/auth.module.ts`, `src/auth/auth.controller.spec.ts`: logout identifies the authenticated user and disconnects that user's active sockets before clearing the cookie.
- `messenger-backend/src/chat/chat.service.ts`, `src/chat/chat.service.spec.ts`: add the peer's read marker to chat-list metadata without exposing other private fields.
- `messenger-backend/src/messages/messages.service.ts`, `src/messages/messages.service.spec.ts`: preserve transaction-before-broadcast behavior and verify socket broadcast happens once after commit.
- `messenger-backend/package.json`, `messenger-backend/package-lock.json`: add `cookie` 0.7.2 as a direct dependency and `@types/cookie` for typed handshake parsing; add `socket.io-client` 4.8.3 as a dev dependency for the Socket.IO E2E suite. Do not rely on transitive dependencies.
- `frontend/package.json`, `frontend/package-lock.json`: add `socket.io-client` 4.8.3, compatible with the existing server 4.8.3.
- `frontend/lib/realtime.ts` (new): typed Socket.IO event and acknowledgement contracts, including the safe `exception` event, cookie-credentialed client creation, timeout/error conversion, and no token handling.
- `frontend/components/chat-view.tsx` (created in phase 3): connect/disconnect lifecycle, active-room join/leave, send acknowledgement, broadcast dedupe, read receipt UI, and history reconciliation after reconnect.
- `frontend/lib/types.ts`, `frontend/lib/api.ts`: add `peerLastReadMessageId` to `ChatSummary` and use the existing authenticated HTTP history API after reconnect.
- `messenger-backend/test/realtime.e2e-spec.ts` (new, guarded by the dedicated phase 4 test database; uses `socket.io-client` as a backend dev dependency) and the local browser smoke flow: authenticated Socket.IO delivery, denial, logout, reconnect, and cookie behavior.
- `docker-compose.phase4-test.yml` (new): a `phase4-test`-profiled, internal-only backend test service with dev dependencies, and dedicated test PostgreSQL/Redis services. Run it under Compose project `swiftalk-phase4-test`, with separate namespaced volumes, no host-published ports, dedicated secrets, and only the `swiftalk_phase4_test` database. Never mount the regular app's volumes.
- `README.md`, `frontend/README.md`, `messenger-backend/README.md`: document handshake auth, event payloads/acknowledgements, and the local browser requirements.

## Tasks

### Task 1: Authenticate Socket.IO connections with the session cookie

**Files:**
- Modify: `messenger-backend/src/chat/chat.gateway.ts`
- Create: `messenger-backend/src/chat/socket-auth.ts`
- Modify: `messenger-backend/src/configure-app.ts` to provide the strict Engine.IO Origin validator
- Modify/test: `messenger-backend/src/auth/auth.controller.ts`, `src/auth/auth.module.ts`, `src/auth/auth.controller.spec.ts`
- Modify/test: `messenger-backend/src/realtime/realtime.service.ts`, new `src/realtime/realtime.service.spec.ts`
- Modify: `messenger-backend/package.json`, `messenger-backend/package-lock.json`
- Test: `messenger-backend/src/chat/chat.gateway.spec.ts`, new `src/chat/socket-auth.spec.ts`

**Interfaces:**
- Consumes: `AUTH_COOKIE_NAME` from `src/auth/auth-cookie.ts`, the raw Socket.IO handshake `cookie` and `origin` headers, `JWT_SECRET`, and `FRONTEND_ORIGIN`.
- Produces: `authenticateSocketHandshake(cookieHeader: string | undefined, origin: string | undefined, jwtSecret: string, frontendOrigin: string): { userId: number; expiresAtMs: number }`, or a safe authentication/origin error. `expiresAtMs` is Unix time in milliseconds. Gateway stores `userId` and expiration in `socket.data`; invalid cookie/JWT produces a generic `connect_error` with `data.code: 'UNAUTHORIZED'`. The browser client passes no JWT in Socket.IO `auth` or query parameters.
- The gateway's Engine.IO `allowRequest` uses `allowValidatedSocketOrigin(req, callback)` to reject a missing/non-exact Origin before transport acceptance; `server.use()` verifies cookie/JWT before the Socket.IO namespace connection is established. `handleConnection` runs only for an authenticated socket.
- Logout has the signature `logout(@Req() req: ExpressRequest & { user: { userId: number } }, @Res({ passthrough: true }) response: Response)` and calls `RealtimeService.disconnectUser(req.user.userId)`; `AuthModule` imports `RealtimeModule`. The gateway places authenticated sockets in a private `user_${userId}` room so a single-instance server can disconnect every active socket for that account.

- [ ] **Step 1: Add unit tests** named `accepts_valid_session_cookie_from_exact_frontend_origin`, `rejects_missing_cookie`, `rejects_malformed_cookie`, `rejects_invalid_signature`, `rejects_expired_token`, `rejects_missing_origin`, `rejects_untrusted_origin`, `rejects_invalid_cookie_before_namespace_connection`, `disconnects_socket_when_jwt_expires`, and `disconnects_all_user_sockets_on_logout`. Assert user ID/expiry on success, only the requested user's sockets are disconnected, and safe error classification on failure; assert no token value appears in the error. Replace the existing test that authenticates from `handshake.auth.token` with the cookie-handshake test.
- [ ] **Step 2: Run `cd messenger-backend; npm test -- --runInBand socket-auth.spec.ts chat.gateway.spec.ts auth.controller.spec.ts realtime.service.spec.ts`.** Expected: new handshake, logout-revocation, and socket-routing cases fail before implementation; existing behavior remains green where unchanged.
- [ ] **Step 3: Add `cookie` 0.7.2 and its TypeScript declarations** with `cd messenger-backend; npm install cookie@0.7.2; npm install --save-dev @types/cookie`, then implement cookie parsing and JWT verification using `parse`, `AUTH_COOKIE_NAME`, and existing `JWT_SECRET`. In `configure-app.ts`, add `allowValidatedSocketOrigin(req: IncomingMessage, callback: (error: string | null | undefined, allowed: boolean) => void): void` and require `req.headers.origin === validatedFrontendOrigin`; unlike the CORS callback, reject a missing Origin. Configure the gateway's `allowRequest` to use this validator before transport acceptance; CORS alone is insufficient.
- [ ] **Step 4: Install a Socket.IO `server.use()` authentication middleware in `afterInit(server)`, before the server accepts connections.** It calls the helper before namespace connection, requires numeric `sub` and `exp`, stores verified `userId` and `expiresAtMs` in `socket.data`, and rejects invalid sessions with a generic `connect_error` whose `data.code` is `UNAUTHORIZED`. Keep `handleConnection` for authenticated socket bookkeeping, join the private user room there, and schedule socket disconnection at JWT expiry using a gateway map keyed by socket ID; clear and delete the timer when that socket disconnects. Test the timer by advancing a fake clock and asserting `disconnect(true)` is called once.
- [ ] **Step 5: Add logout socket revocation.** Pass the authenticated `userId` into `AuthController.logout`, invoke `RealtimeService.disconnectUser(userId)`, and then clear the HttpOnly cookie. Make the service safe when no Socket.IO server has initialized, and test that logout disconnects only the specified user's socket room.
- [ ] **Step 6: Verify** with `cd messenger-backend; npm test -- --runInBand socket-auth.spec.ts chat.gateway.spec.ts auth.controller.spec.ts realtime.service.spec.ts` and `cd messenger-backend; npm run build`; expected: valid browser-cookie handshakes authenticate, missing/invalid/expired cookies and bad origins are rejected, logout and expiry disconnect sockets, and build succeeds.
- [ ] **Step 7: Review and commit Task 1-owned changes.** Inspect the staged diff and ensure it contains only phase 4 changes; do not stage the whole backend lockfile if it also contains phase 2/3 edits. Defer the commit if the lockfile changes cannot be safely isolated.

### Task 2: Enforce room authorization and implement explicit acknowledgements

**Files:**
- Modify/test: `messenger-backend/src/chat/chat.gateway.ts`, `src/chat/chat.gateway.spec.ts`
- Modify/test: `messenger-backend/src/realtime/realtime.service.ts`, `src/realtime/realtime.service.spec.ts`
- Modify: event DTOs under `messenger-backend/src/chat/dto/`
- Create/test: `messenger-backend/src/common/filters/ws-exception.filter.ts`, `src/common/filters/ws-exception.filter.spec.ts`
- Modify/test only if needed: `messenger-backend/src/messages/messages.service.ts`, `src/messages/messages.service.spec.ts`

**Interfaces:**
- Consumes: authenticated `socket.data.userId`, existing strict DTO validation, `ChatService.isUserInChat`, `ChatService.markChatRead`, and `MessagesService.createMessage`.
- Produces: the exact contracts in “Event Contracts”; denied room/event requests receive a safe acknowledgement and do not disconnect an otherwise valid socket. DTO failures use the separate safe `exception` event defined above. Keep room names `chat_${chatId}` and existing `new_message` event name.
- Handler ack types are event-specific: `join_chat` uses `EventAck<{ chatId: number }>`, `send_message` uses `EventAck<{ message: ChatMessage }>`, and `read_messages` uses `EventAck<{ chatId: number; lastReadMessageId: number }>`. Each handler invokes its `@Ack()` callback exactly once on success or recoverable failure. Nest's `@Ack()` opts out of automatic return-value acknowledgement, so do not assume returning a value invokes the client callback.

- [ ] **Step 1: Add gateway tests** named `joins_room_only_for_chat_participants`, `returns_forbidden_ack_without_disconnect_for_non_member`, `acks_message_only_after_persistence`, and `returns_error_ack_without_broadcast_when_message_creation_fails`. Assert each handled event invokes its ack callback exactly once, unauthorized events do not call message/read writes or join rooms, and a failed create produces an error ack with no `new_message` broadcast.
- [ ] **Step 2: Add read event tests** named `persists_read_marker_before_broadcast`, `broadcasts_chat_user_and_persisted_read_marker`, and `does_not_broadcast_invalid_read_marker`; assert the marker validation completes before the broadcast call and that both acknowledgement and broadcast carry the stored `lastReadMessageId`, never a lower request value.
- [ ] **Step 3: Add `does_not_leak_validation_details_in_exception_event`** for the WebSocket exception filter; assert invalid payload produces only `{ code: 'BAD_REQUEST', message: 'Invalid event payload' }` and does not expose invalid values or stack text. Run `cd messenger-backend; npm test -- --runInBand chat.gateway.spec.ts realtime.service.spec.ts messages.service.spec.ts chat.service.spec.ts ws-exception.filter.spec.ts`. Expected: new acknowledgement/read/filter/chat-summary assertions fail before implementation while existing transaction tests continue to pass.
- [ ] **Step 4: Implement manual acknowledgements with Nest's `@Ack()`** using a shared `EventAck` discriminated union matching Event Contracts. Call the ack callback exactly once after each handler completes; for `send_message`, call it only after `MessagesService.createMessage` resolves after commit. `@Ack()` disables Nest's automatic acknowledgement from a handler's return value, so do not rely on return values. Map known authorization/not-found errors to safe codes and messages; send a generic internal error for unexpected failures. Attach the WebSocket exception filter so DTO validation failures raised before handler execution use the separate `exception` event. Do not include exception stacks, SQL, or JWT data.
- [ ] **Step 5: Keep room management minimal and update read receipts.** Check membership before `join_chat`; call `markChatRead` before ack/broadcast, and emit `messages_read` with the returned persisted `lastReadMessageId`. Preserve `MessagesService` as the single place that commits and emits a created message; do not emit a duplicate from the gateway.
- [ ] **Step 6: Add `peerLastReadMessageId` to chat summaries** by selecting the other participant's `lastReadMessageId`; return `null` when absent and no peer email/password/preferences. Add tests for null and numeric values. This supports read state after the client first loads or refreshes history.
- [ ] **Step 7: Verify** with `cd messenger-backend; npm test -- --runInBand chat.gateway.spec.ts realtime.service.spec.ts messages.service.spec.ts chat.service.spec.ts ws-exception.filter.spec.ts` and `cd messenger-backend; npm run build`; expected: event contracts, persistence ordering, room checks, read receipts, safe validation errors, and additive chat summary field pass.
- [ ] **Step 8: Review and commit Task 2-owned backend files** only.

### Task 3: Build the mockup-based app shell and connect the chat view

**Files:**
- Modify: `frontend/app/layout.tsx`, `frontend/app/page.tsx`, `frontend/app/login/page.tsx`, `frontend/app/register/page.tsx`, `frontend/app/account/page.tsx`, `frontend/app/globals.css`, `frontend/components/auth-form.tsx`
- Create: `frontend/app/chats/layout.tsx`, `frontend/components/app-shell.tsx`, `frontend/components/profile-modal.tsx`
- Modify: `frontend/package.json`, `frontend/package-lock.json`
- Create: `frontend/lib/realtime.ts`
- Modify: `frontend/components/chat-view.tsx`, `frontend/lib/types.ts`

**Interfaces:**
- Consumes: phase 3 `ChatMessage`, `ChatSummary`, `getChatMessages`, `getCurrentUser`, and `NEXT_PUBLIC_API_URL`; backend event contracts from Task 2.
- Produces: a shared app shell based on `Makets/home.png` and `Makets/home-menu.png`, login/registration routes based on their mockups, and a basic own-profile modal based on `Makets/profile-modal.png`. On desktop, navigation/chat list stay beside the active chat; on narrow screens the list and conversation become separate views with navigation available from a menu. Keep profile status neutral until Phase 5 and do not expose active photo/edit controls before their phases. Registration retains the backend-required email field even though the mockup omits it; password confirmation is frontend-only. Successful login navigates to `/chats`; `/account` remains reachable through shared navigation. The chat socket uses `withCredentials: true` with no token in JavaScript options. Its typed operations are `joinChat(chatId): Promise<void>` and `sendMessage(chatId, content): Promise<ChatMessage>` backed by the event acknowledgements.

- [ ] **Step 1: Implement the shared app shell** from `Makets/home.png` and `Makets/home-menu.png`: persistent navigation, search/chat-list region, and active conversation region. On narrow viewports use a menu/drawer and switch between the list and conversation without losing the active chat route; keep keyboard focus and accessible labels usable.
- [ ] **Step 2: Align authentication routes with the mockups.** Update registration/login navigation so login enters `/chats`, registration retains the required email field plus frontend-only password confirmation, and authenticated users can reach `/account` from shared navigation. Do not change backend auth contracts or fabricate an email value.
- [ ] **Step 3: Add the basic own-profile modal** opened from the shell profile control. Show current-user avatar fallback, display name, and username, and support close/Escape behavior. Keep presence neutral until Phase 5; defer editing/settings to Phase 6 and photo upload to Phase 7. Treat mockup people as examples, not bundled assets.
- [ ] **Step 4: Add `socket.io-client` 4.8.3** as a frontend runtime dependency with `cd frontend; npm install socket.io-client@4.8.3`.
- [ ] **Step 5: Define client event and ack types** in `frontend/lib/realtime.ts` to match Event Contracts, including the server's safe `exception` event. Create the socket with `withCredentials: true`; do not set `auth.token`, add a URL token, or read the HttpOnly cookie from JavaScript.
- [ ] **Step 6: Connect from the active chat view** on mount, join the selected room only after `connect`, and disconnect cleanly on route change/unmount so the server removes the socket from the old room. Surface `connecting`, `connected`, and recoverable `disconnected` states without hiding loaded history.
- [ ] **Step 7: Switch the composer to `sendMessage`** while retaining HTTP history fetch. Before emitting, retain the latest known message ID and disable duplicate sends while the acknowledgement is pending. On success, merge the acknowledged message by `id`; also merge `new_message` broadcasts by `id` so the sender does not render the same persisted message twice.
- [ ] **Step 8: Handle ack errors, safe `exception` events, and timeouts.** Use the 10-second acknowledgement bound from Event Contracts. Surface the generic validation error on `exception` without exposing payload details; keep the draft after failure. For a timeout or `INTERNAL_SERVER_ERROR` ack, page HTTP history back to the pre-send message ID (or history start), merge by ID, and check for a message by this sender with the pending content among the recovered records. If a plausible match exists, treat delivery as uncertain/completed and do not enable retry; only offer manual retry after complete reconciliation finds no plausible match. Never automatically resend a send whose outcome is uncertain.
- [ ] **Step 9: Run `cd frontend; npm run lint` and `cd frontend; npm run build`;** expected: auth navigation, profile modal, responsive shell, and chat client compile without exposing a token and the conversation still loads from HTTP when Socket.IO is disconnected.
- [ ] **Step 10: Review and commit Task 3-owned files** only.

### Task 4: Add read receipts and recover after reconnect

**Files:**
- Modify: `frontend/components/chat-view.tsx`, `frontend/lib/realtime.ts`, `frontend/lib/types.ts`, `frontend/lib/api.ts`
- Modify/test only if needed: backend read event tests and `chat.service.spec.ts`

**Interfaces:**
- Consumes: `messages_read { chatId, userId, lastReadMessageId }`, the active chat's `ChatSummary` from `getUserChats()` (including `peerLastReadMessageId`), `read_messages` ack, and HTTP cursor history from phase 3.
- Produces: own messages show “Отправлено” after successful persistence ack and “Прочитано” when the peer's read marker reaches that message ID. The conversation rejoins the active room on reconnect, refetches the newest HTTP history page, merges by message ID, then advances the local user's read marker only while the conversation is visible and active.

- [ ] **Step 1: Send `read_messages`** for the latest message in the active conversation once both HTTP history and the socket are ready, when a new `new_message` arrives while the document is visible and the selected chat is active, and when the page becomes visible again. If history loads before the socket connects, reevaluate after `connect`; after reconnect, do this only after room rejoin and history reconciliation. Do not mark messages read while the page is hidden, the chat is not active, or no persisted message exists.
- [ ] **Step 2: Update own-message status** from the active chat summary loaded through `getUserChats()` and `messages_read` broadcasts only when `chatId` matches the active chat and `userId` matches its peer; treat own messages with `id <= lastReadMessageId` as read. Reuse the phase 3 chat-list lookup used to validate the active chat; do not add a new endpoint. Ignore the current user's own receipt broadcast and receipts for other chats. Do not show read state based only on the local send acknowledgement.
- [ ] **Step 3: Recover on `connect` after an interruption.** Capture the newest known message ID when the socket disconnects. On `connect`, await the active chat's successful `joinChat` acknowledgement, fetch the newest 20 messages over HTTP, then page backwards until that captured message is included; if there was no known message ID or it is not found, continue until history ends. Merge all fetched/broadcast messages by persisted `id`, restore read state, and stop any stale connecting/reconnecting indicator. Do not replay unsent events automatically.
- [ ] **Step 4: Handle authentication rejection.** If `connect_error.data.code === 'UNAUTHORIZED'` because the session is absent/expired, disconnect client retries, retain visible history, and show a link/action to log in again. If the user logs out from another tab, server-side user-room disconnection closes the current socket.
- [ ] **Step 5: Verify** with `cd frontend; npm run lint`, `cd frontend; npm run build`, and `cd messenger-backend; npm test -- --runInBand chat.gateway.spec.ts realtime.service.spec.ts chat.service.spec.ts`; expected: all commands exit 0 and the browser flow in Task 5 confirms receipt and reconnect state is consistent with PostgreSQL history. The frontend currently has no test runner and this phase does not add one.

### Task 5: Verify the browser flow, security boundaries, and documentation

**Files:**
- Create: `messenger-backend/test/realtime.e2e-spec.ts` guarded by an explicit disposable database URL
- Modify: `messenger-backend/package.json`, `messenger-backend/package-lock.json` to add `socket.io-client` 4.8.3 as a test-only dependency
- Create: `docker-compose.phase4-test.yml` for an internal-only E2E runner using the Dockerfile `test` target and dedicated PostgreSQL/Redis services
- Modify if necessary: backend gateway/auth tests and `frontend/components/chat-view.tsx`
- Update: root, frontend, and backend README files with the Socket.IO client and cookie-handshake setup required to run the demo
- Manual verification: real browser connected to the local Docker Compose stack

**Interfaces:**
- Consumes: phase 2 login/logout, phase 3 direct chat/history, and phase 4 socket auth, send ack, `new_message`, read receipts, and reconnect behavior.
- Produces: repeatable evidence that two test users in separate browser contexts can exchange a persisted real-time message, receive its read receipt, recover missed messages, and cannot subscribe to another user's chat.

- [ ] **Step 1: Add the Socket.IO E2E suite.** Install `socket.io-client` 4.8.3 as a backend dev dependency with `cd messenger-backend; npm install --save-dev socket.io-client@4.8.3`. Create coverage for valid cookie/origin handshakes and rejected origins over both polling and WebSocket transport (set `transports: ['websocket']` for the WebSocket case), missing/invalid/expired credentials, denied non-member room/message/read events, one persisted row and one `new_message` per successful send, acknowledgement after commit, persisted read-marker broadcast, and logout socket revocation. Before importing `AppModule`, require and validate `PHASE4_TEST_DATABASE_URL`, require its database name to be exactly `swiftalk_phase4_test`, and assign it to `DATABASE_URL`; dynamically import `AppModule` only after this guard. Build the Nest test app, call `configureApp` with the configured `FRONTEND_ORIGIN` and `CsrfService.protection`, then listen on an ephemeral loopback port. Create uniquely named users for two chat participants and one non-member; register and log in all three through separate HTTP cookie agents, using a CSRF token for each mutation, and retain each agent's session-cookie pair separately. For each Node Socket.IO client, retain only its matching `swifttalk_session=<value>` pair from `Set-Cookie` (remove attributes such as `Path` and `HttpOnly`) and pass it with the exact `FRONTEND_ORIGIN` in `extraHeaders: { Cookie, Origin }`; do not reuse another user's cookie, rely on a browser cookie jar, or omit Origin. In `afterAll`, remove only test-owned messages, participants, chats, and users in foreign-key order, then close the app even if cleanup fails. Never fall back to the regular `DATABASE_URL` or reset/drop a database.
- [ ] **Step 2: Add the isolated Compose test stack.** Create `docker-compose.phase4-test.yml` with dedicated `postgres`, `redis`, and `backend-test` services. Use project name `swiftalk-phase4-test` so databases/volumes are namespaced away from the demo. Set the PostgreSQL database to `swiftalk_phase4_test`, all `DATABASE_URL` / phase test URLs to that DB, `REDIS_URL=redis://redis:6379`, and map required distinct `PHASE4_TEST_JWT_SECRET` / `PHASE4_TEST_CSRF_SECRET` values into `JWT_SECRET` / `CSRF_SECRET`. Require both secrets at Compose config time, each unique valid base64url meeting the existing 32-byte minimum. Set `AUTH_COOKIE_SECURE=false` and `FRONTEND_ORIGIN=http://localhost:3000`; publish no host ports and never mount demo volumes. Build the backend test service from a Dockerfile `test` target that retains dev dependencies; the E2E process listens on an ephemeral loopback port inside its container.
- [ ] **Step 3: Initialize only the test stack.** Start services with `docker compose --env-file .env.phase4-test -p swiftalk-phase4-test -f docker-compose.phase4-test.yml --profile phase4-test up --build -d postgres redis`. Apply migrations through the isolated backend test image to `swiftalk_phase4_test` only. Do not start, stop, or reuse the normal project's containers or volumes for this suite; retain the test volumes for diagnosis and never run `down -v`.
- [ ] **Step 4: Run phase 4 checks.** Run the guarded E2E suites with `docker compose --env-file .env.phase4-test -p swiftalk-phase4-test -f docker-compose.phase4-test.yml --profile phase4-test run --build --rm backend-test sh -c "npx prisma migrate deploy && npm run test:e2e -- --runInBand"`; all phase 1–4 test URLs point to this dedicated DB. Run DB-independent backend tests, build, and lint with `cd messenger-backend; npm test -- --runInBand chat.gateway.spec.ts socket-auth.spec.ts auth.controller.spec.ts realtime.service.spec.ts messages.service.spec.ts chat.service.spec.ts ws-exception.filter.spec.ts`; `cd messenger-backend; npm run build`; and `cd messenger-backend; npm exec -- eslint "src/**/*.ts" "test/**/*.ts"`; then run `cd frontend; npm run lint` and `cd frontend; npm run build`. Omit `--fix` because the backend lint script auto-edits files. Expected: all checks pass and no test touches demo data.
- [ ] **Step 5: Run a real-browser smoke flow** with two separate browser profiles on the local stack: log in as both users, open the same direct chat, send a first message and have the recipient read it, then send a second message while the recipient is away; verify only the first shows “Прочитано” until the recipient returns. Verify duplicate delivery renders once, current-user receipt broadcasts and receipts for unrelated chats are ignored, and logout closes active sockets. Simulate a connection interruption around a send so the sender misses its acknowledgement while the recipient receives the persisted broadcast; after reconnect, verify history contains one copy and the client does not resend automatically. Confirm the Task 5 Socket.IO E2E cases reject cross-origin and non-member requests. Verify no JWT appears in browser storage, socket query strings, or `handshake.auth`.
- [ ] **Step 6: Document** the cookie-authenticated handshake, required exact frontend Origin, event request/ack/broadcast contracts, ack timeout behavior, and the fact that this single-instance phase does not use Redis Adapter or Redis Presence.
- [ ] **Step 7: Validate Compose configurations** with `docker compose config` and `docker compose --env-file .env.phase4-test -p swiftalk-phase4-test -f docker-compose.phase4-test.yml --profile phase4-test config`; confirm the isolated test project publishes no host ports, uses separate volumes, and targets only `swiftalk_phase4_test`. Review the complete phase diff against phase 3 and the initial worktree; preserve all prior phase work.
- [ ] **Step 8: Commit only phase 4-owned changes** after tests, browser smoke flow, documentation, and diff review pass. Inspect the staged diff, including shared package lockfiles, and do not include pre-existing phase 2/3 work.

## Completion Criteria

- Browser Socket.IO handshakes authenticate using the HttpOnly session cookie and exact configured frontend Origin; the JWT is never exposed to JavaScript or URLs.
- Missing, malformed, invalid, expired, origin-less, and untrusted-origin handshakes fail safely. Socket connections close on JWT expiry and logout.
- Only authenticated chat participants can join rooms, send messages, or advance read markers; recoverable event errors do not silently disconnect a valid user.
- A successful `send_message` persists before acknowledgement and broadcasts exactly one stored `new_message`; sender ack and room broadcast merge into one UI message.
- HTTP history remains the source of truth after initial load and reconnect; missing history is recovered without replaying sends automatically.
- Sender sees sent/read state from the persisted message acknowledgement and peer read marker/broadcast; read state survives page reload.
- Existing phase 3 HTTP endpoints and response shapes remain compatible except for the additive `peerLastReadMessageId` field.
- Backend tests/build/lint, frontend lint/build, guarded database e2e tests, Compose validation, and the real-browser two-user smoke flow pass.
- No Redis Adapter, Redis-backed Presence, typing indicator, or attachments are pulled into phase 4.

## Recovery

- Use only the dedicated `swiftalk_phase4_test` PostgreSQL database for E2E data. Do not reset retained project volumes or remove unowned test data.
- If cookie authentication fails in the browser, inspect the actual handshake `Origin`, cookie presence, configured frontend/API hostnames, and `withCredentials`; do not switch to a readable token, query token, weaker SameSite/Secure settings, or wildcard Origin.
- If acknowledgement or broadcast behavior is uncertain after a disconnect, reload persisted history before allowing manual resend. Never auto-replay a `send_message` whose database commit status is unknown.
- If receipt state differs after reconnect, treat PostgreSQL `lastReadMessageId` as authoritative and repair the client view from `GET /chat/user` plus HTTP history.
- If a required change alters a phase 3 response or auth contract beyond the listed additive peer read marker, update this plan and phase 3 documentation before implementing the breaking change.
