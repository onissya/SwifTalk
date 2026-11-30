# Phase 3 Direct Chats Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let authenticated users open a one-to-one conversation from a profile, browse their chat list and message history, and send text messages through the existing HTTP API.

**Architecture:** Keep NestJS, Prisma, and PostgreSQL as the source of chat and message data, and build the chat list and conversation pages in the existing Next.js App Router frontend. Reuse the phase 1 chat, read-marker, and cursor-pagination backend behavior where it already meets the contract; add only the metadata or UI integration missing for this phase. The frontend uses HTTP and refetch/reload behavior in this phase. The current backend may continue emitting its existing Socket.IO event after an HTTP message write, but the phase 3 UI does not connect to or depend on Socket.IO; live UI updates and reconnect handling are phase 4.

**Tech Stack:** NestJS 11, TypeScript, Prisma 7, PostgreSQL 16, Next.js 16 App Router, React 19, Jest, Supertest, Docker Compose.

**Spec:** `docs/SWIFTALK-MVP-ROADMAP.md`, sections “Каким должен быть MVP”, “Фаза 3. Личные чаты”, “Правила завершения каждой фазы”, and “Критерии завершения / MVP Core”.

## Global Constraints

- Run the demo locally with Docker Compose on one computer; use test accounts and fabricated messages. Do not expose PostgreSQL or Redis ports or require LAN access.
- Preserve HttpOnly-cookie authentication and CSRF protection for browser mutations. Do not put JWTs in browser storage or add frontend Socket.IO integration in this phase; existing backend gateway code may remain unchanged.
- Enforce chat membership on every chat and message read/write; a client-supplied chat ID is not proof of access.
- Preserve existing successful HTTP response shapes unless this plan explicitly adds fields; keep the common error response contract from phase 1.
- Keep one direct chat per unordered pair. Preserve the existing duplicate-create HTTP 400 behavior; the UI must find/reuse an existing chat and recover from a concurrent duplicate-create response by reloading the user's chat list.
- Sort the chat list by `lastMessageAt DESC NULLS LAST`, then `createdAt DESC`; keep a new empty chat visible after older chats.
- Keep message history cursor-based and deterministic (`createdAt DESC, id DESC`) with a page size of 20 in the UI and a backend maximum of 100.
- Phase 3 message sending uses the authenticated HTTP endpoint. Do not add frontend Socket.IO listeners, typing, presence, or reconnect recovery; these belong to later phases.
- Do not create a chat with the current user in phase 3; the backend rejects self-chat and the dedicated “Избранное” chat belongs to phase 6.
- Render message bodies as plain text through React escaping; do not interpret user content as HTML or Markdown.
- Preserve the current worktree, including uncommitted phase 2 changes. Before each task, inspect the relevant diff and modify only gaps required by this plan; do not reset, overwrite, or stage unrelated changes.
- Commands run in `messenger-backend` must be prefixed with `cd messenger-backend;` when invoked from the repository root. Use a disposable database for integration tests; never reset or delete the user's retained database or Docker volumes.

## Review Focus

- An authenticated user requests another user's chat ID or message history: return the existing forbidden/not-found contract and no chat data; cover chat-service denial in Task 1 and HTTP denial in Task 4.
- A username profile starts a conversation that already exists or races with another create request: navigate to the canonical chat without creating a duplicate; cover existing-chat reuse in Task 4's browser smoke flow and race uniqueness/HTTP 400 in the backend integration test. Cover frontend race recovery by opening the same profile in two tabs for the same account and submitting both actions concurrently; the losing request refetches the list and navigates to the canonical chat.
- A user opens their own profile: do not offer direct-chat creation; “Избранное” is deferred to phase 6. Cover in Task 2's profile behavior and Task 4's smoke flow.
- A cursor is malformed, belongs to another chat, or is used across a page boundary: return a safe client error and do not expose another chat's messages; cover invalid/cross-chat cursors in Task 1 and pagination boundaries in Task 4's browser smoke flow.
- A participant opens a chat with no messages or a message body containing HTML-like text: render an empty state or literal text, without markup execution; verify the visible behavior in Task 4's browser smoke flow (no frontend test framework is currently configured).
- A read marker moves backwards or targets a message from a different chat: reject/ignore it without reducing the stored marker; cover in Task 1 using existing and added read-marker tests.

## File Map

- `messenger-backend/src/chat/chat.service.ts`, `src/chat/chat.controller.ts`, `src/chat/chat.service.spec.ts`: chat-list metadata, direct-chat creation behavior, membership, and read-marker contract.
- `messenger-backend/src/messages/messages.controller.ts`, `src/messages/messages.service.ts`, `src/messages/messages.service.spec.ts`: authenticated history and HTTP message creation behavior. Change only if the current implementation misses an acceptance condition.
- `messenger-backend/test/direct-chat.integration.e2e-spec.ts`: database-level one-chat-per-user-pair race test; retain disposable-database guard and cleanup.
- Create `messenger-backend/test/chat-messaging.e2e-spec.ts`: authenticated HTTP flow using three unique test users; skip the suite unless explicit `PHASE3_TEST_DATABASE_URL` is set, use that URL as `DATABASE_URL` before dynamically importing `AppModule`, and clean up only rows created by this test.
- `frontend/lib/types.ts`, `frontend/lib/api.ts`: typed chat/message records and authenticated API helpers, reusing the existing `/auth/me` endpoint to identify the current sender.
- `frontend/app/page.tsx`, `frontend/components/user-profile.tsx`, `frontend/components/user-search.tsx`: expose a signed-in user's chat list and a profile action to open or create a conversation.
- Create `frontend/app/chats/page.tsx`, `frontend/app/chats/[chatId]/page.tsx`, `frontend/components/chat-list.tsx`, and `frontend/components/chat-view.tsx`: list and conversation routes/UI.
- `frontend/app/globals.css`: minimal layout and responsive styles needed to make chat list and message thread usable. A visual redesign is explicitly out of scope.
- `frontend/README.md`, root `README.md`, and `messenger-backend/README.md`: document routes and the phase 3 HTTP flow only if existing instructions become inaccurate or incomplete.

## Tasks

### Task 1: Verify and close backend chat contracts

**Files:**
- Inspect/modify: `messenger-backend/src/chat/chat.service.ts`, `src/chat/chat.controller.ts`
- Inspect/modify: `messenger-backend/src/messages/messages.controller.ts`, `src/messages/messages.service.ts`
- Test/update: `messenger-backend/src/chat/chat.service.spec.ts`, `src/messages/messages.service.spec.ts`
- Test/update: `messenger-backend/test/direct-chat.integration.e2e-spec.ts`

**Interfaces:**
- Consumes: the existing authenticated routes `POST /chat` (`{ userId, chatName }`), `GET /chat/user`, `POST /chat/:chatId/read` (`{ lastMessageId }`), `GET /messages/chat/:chatId?limit=20&cursor=<messageId>`, and `POST /messages` (`{ chatId, content }`).
- Produces: backend behavior sufficient for the phase 3 UI: each user's chat list includes existing `chatId`, `lastMessage` and `unreadMessages` fields plus `peer: { id, username, name }` and nullable `lastMessageAt`; results use the ordering in Global Constraints. History is limited to chat participants; read markers are monotonic and cannot point outside the chat. Preserve existing fields in chat-list responses when adding these fields. `POST /chat` continues returning its current created-chat object with numeric `id`; no response envelope is added.

- [ ] **Step 1: Add focused unit assertions** in `chat.service.spec.ts` named `returns_peer_metadata_and_latest_message_time`, `sorts_chats_by_activity_with_empty_chats_last`, `lists_only_current_users_chats`, `returns_only_peer_public_fields`, `rejects_read_by_non_participant`, `rejects_read_marker_from_another_chat`, and `does_not_move_read_marker_backwards`; add message-service assertions in `messages.service.spec.ts` named `denies_history_to_non_participants` and `rejects_cursor_from_another_chat`. Assert exact returned fields/order or exception class, and that no write/query returning protected records occurs after denial.
- [ ] **Step 2: Run the targeted unit tests** with `cd messenger-backend; npm test -- --runInBand chat.service.spec.ts messages.service.spec.ts`. Confirm new assertions fail for missing behavior and existing assertions still pass. The authenticated HTTP E2E suite is added and run in Task 4.
- [ ] **Step 3: Implement only backend gaps.** Use Prisma `select`/`include` for the other participant's public fields; do not return their email, password hash, or private preferences. Select the preview message with `createdAt DESC, id DESC` so it agrees with the history order, return `Chat.lastMessageAt`, and order chat rows as specified in Global Constraints. Keep access checks before returning messages or changing read state.
- [ ] **Step 4: Verify backend tests** with the same targeted unit/e2e commands; expected: all pass. Run the disposable direct-chat integration test when `PHASE1_TEST_DATABASE_URL` points to a disposable migrated database; expected: concurrent reverse-order requests leave exactly one chat.
- [ ] **Step 5: Review backend diff** for response compatibility, membership checks, SQL parameterization, and unchanged duplicate-create semantics.

### Task 2: Add typed API helpers and open-or-create navigation

**Files:**
- Modify: `frontend/lib/types.ts`, `frontend/lib/api.ts`
- Modify: `frontend/components/user-profile.tsx`, `frontend/components/user-search.tsx`

**Interfaces:**
- Consumes: phase 2 `apiFetch<T>()`, authenticated profile display, `GET /chat/user`, and `POST /chat`.
- Produces: these frontend types and typed calls (JSON timestamps are ISO strings):
  - `ChatSummary = { chatId: number; peer: { id: number; username: string; name: string | null }; lastMessage: string | null; lastMessageAt: string | null; unreadMessages: number }`.
  - `ChatMessage = { id: number; chatId: number; senderId: number; content: string; createdAt: string }`.
  - `ChatReadState = { userId: number; chatId: number; lastReadMessageId: number }`.
  - `getCurrentUser(): Promise<CurrentUser>` using `GET /auth/me`; `getUserChats(): Promise<ChatSummary[]>`; `createDirectChat(userId: number, chatName: string): Promise<{ id: number }>`; `getChatMessages(chatId: number, limit?: number, cursor?: number): Promise<ChatMessage[]>`; `sendChatMessage(chatId: number, content: string): Promise<ChatMessage>`; `markChatRead(chatId: number, lastMessageId: number): Promise<ChatReadState>`.
  - The profile action passes `peer.name?.trim() || peer.username` as `chatName` to the existing `POST /chat` contract and navigates to `/chats/{response.id}`. It does not alter the backend's create response.

- [ ] **Step 1: Define `ChatSummary`, `ChatMessage`, and `ChatReadState`** exactly as listed in Interfaces; represent server JSON timestamps as ISO strings. Reuse `CurrentUser` for `/auth/me`.
- [ ] **Step 2: Add the typed API helpers** with the signatures in Interfaces. Use `apiFetch` so cookies and CSRF behavior stay centralized; encode path parameters and pass history `limit`/`cursor` as query parameters.
- [ ] **Step 3: Add the profile “Открыть чат” action.** Fetch `/auth/me`; when viewing that user's own profile, do not show the action. For another user, fetch the current chat list, navigate to an existing chat where `peer.id` matches the target user, otherwise create it. If creation fails (including a duplicate-create race), refetch the chat list once; navigate if the matching chat now exists, otherwise show the original creation error. Do not branch on the localized error message text. If the visitor is not signed in, link to `/login`.
- [ ] **Step 4: Run `cd frontend; npm run lint` and `cd frontend; npm run build`;** expected: both exit 0 and the profile still handles unauthenticated/error/loading states.

### Task 3: Build chat list and paginated conversation UI

**Files:**
- Create: `frontend/app/chats/page.tsx`, `frontend/app/chats/[chatId]/page.tsx`
- Create: `frontend/components/chat-list.tsx`, `frontend/components/chat-view.tsx`
- Modify: `frontend/app/page.tsx`, `frontend/app/globals.css`, `frontend/lib/types.ts`, `frontend/lib/api.ts`

**Interfaces:**
- Consumes: typed phase 3 API helpers and `ChatSummary`/`ChatMessage` from Task 2.
- Produces: `/chats` listing a user's direct chats, and `/chats/{chatId}` showing peer identity and history; messages display sender distinction using `GET /auth/me`'s user ID and display `createdAt` in the browser's locale. The view loads 20 messages initially, requests older pages using the oldest loaded message ID as cursor, and sends plain text through `POST /messages`.

- [ ] **Step 1: Add loading, empty, and error states** for `/chats`; unauthenticated requests show a link to `/login`, while authenticated users see peer identity, last-message preview/time, and unread count. Selecting a row navigates to its conversation.
- [ ] **Step 2: Add the conversation view** with a peer header, history in chronological display order, timestamps, own/peer visual distinction, and an empty-history state. Convert the API's descending history page to chronological order for display.
- [ ] **Step 3: Add older-history pagination** using the oldest record in each descending page as cursor; append older records without duplicates and stop when fewer than the requested page size are returned. If the chat ID is not a positive integer or is not in the user's chat list, show a recoverable error and do not render message data.
- [ ] **Step 4: Add HTTP text sending.** Enforce the existing 1–4000 character backend limit in the form; reject whitespace-only input while preserving the entered content otherwise. Disable duplicate submits while the request is pending, and add the returned message to the view in timestamp/ID order. After failure, preserve the draft and show an actionable error.
- [ ] **Step 5: Mark the latest message from the initial descending history response (the first item) as read** through the authenticated read endpoint when the conversation is opened; skip this call for an empty chat. Do not use an older cursor page to lower the marker or mark read based only on an arbitrary client-provided ID; backend validation remains authoritative.
- [ ] **Step 6: Link the signed-in landing/search experience to `/chats`** and keep current public profile/search behavior. Do not add a visual redesign, theme preferences, presence, or Socket.IO listeners here.
- [ ] **Step 7: Run `cd frontend; npm run lint` and `cd frontend; npm run build`;** expected: both exit 0 with valid `/chats` and dynamic chat routes.

### Task 4: Verify complete phase 3 user flow and document it

**Files:**
- Create: `messenger-backend/test/chat-messaging.e2e-spec.ts`
- Manual verification: local browser smoke flow; do not add a frontend test framework in this phase (none is currently configured).
- Update if required: `README.md`, `frontend/README.md`, `messenger-backend/README.md`

**Interfaces:**
- Consumes: phase 2 registration/login and phase 3 profile, chat list, conversation, REST message, history, unread, and read-marker flows.
- Produces: a repeatable test/check showing two authenticated test users can create/open one direct chat, exchange text through HTTP, reload and see persisted history, and observe read/unread state without accessing another user's chat.

- [ ] **Step 1: Create `chat-messaging.e2e-spec.ts`** following the real-database Nest/Supertest setup in `auth-users.e2e-spec.ts`: skip unless `PHASE3_TEST_DATABASE_URL` is explicitly set; before dynamically importing `AppModule`, assign that URL to `DATABASE_URL`. Register and log in three uniquely named users (two participants and one outsider), retaining separate cookie agents and fetching a CSRF token for each mutation.
- [ ] **Step 2: Add the E2E scenario `creates_lists_sends_reads_and_denies_non_member_access`**: create the direct chat from the first agent, assert numeric response `id`; list as each participant and assert the other peer's public identity and no email; send text from the first agent; assert the second agent sees unread count `1`; fetch history and assert message ID/content/sender/time; request history as outsider and expect 403 with no message data; mark the latest message read as the second agent; refetch chat list and assert unread count `0`.
- [ ] **Step 3: Implement test cleanup** in dependency order for only this scenario's rows: messages, chat participants, chats, then its three users. Ensure cleanup runs if an assertion fails after any subset of fixtures has been created.
- [ ] **Step 4: Run the browser smoke flow** on the local Compose stack using two separate browser contexts/profiles or a logout/login sequence: verify a user's own profile has no “Открыть чат” action; find another user, create a chat, return to the profile and confirm existing-chat reuse; then open the same profile in two tabs for the same account and submit both create actions concurrently, verifying both end at the same chat. Send a message, reload as the recipient and verify persistence/unread count, then open the thread and verify unread state clears. With a fixture of at least 21 messages, load an older page and confirm no duplicate or missing boundary message. Check an empty chat and confirm HTML-like content is displayed literally. The recipient may need to reload/refetch before seeing a new message.
- [ ] **Step 5: Update docs** only where route or startup instructions changed; explicitly state that phase 3 uses HTTP refresh/refetch and live Socket.IO delivery is phase 4.
- [ ] **Step 6: Run phase checks:** run backend unit tests and frontend lint/build. In a fresh PowerShell session set `PHASE3_TEST_DATABASE_URL` to an explicitly disposable PostgreSQL URL, then set `PHASE1_TEST_DATABASE_URL` and `DATABASE_URL` to that same value; run `cd messenger-backend; npx prisma migrate deploy`, `cd messenger-backend; npx prisma migrate status`, and `cd messenger-backend; npm run test:e2e -- --runInBand`. Expected: migrations report up to date and all e2e tests pass, including the guarded chat and direct-chat race suites. Validate with `docker compose config` and complete the local two-user smoke flow. Do not point these variables at the retained demo database.
- [ ] **Step 7: Review the final diff** against the roadmap and initial worktree status; confirm no phase 2 changes were lost or swept into a phase 3 commit, and commit only phase 3-owned paths after review.

## Completion Criteria

- An authenticated user can find another user, open the profile, and open or create exactly one canonical direct chat.
- `/chats` shows the user's chats with peer identity, latest-message preview/time, and unread count; empty and error states are usable.
- A participant can load the latest 20 messages and older pages through deterministic cursor pagination.
- Participants can send text via the existing HTTP API; messages remain after reload and are shown with author distinction and time.
- Opening a chat advances the current user's read marker and updates unread count; it cannot move the marker backwards or accept a message from another chat.
- Users cannot read a chat or its history unless they are participants.
- Phase 3 does not depend on Socket.IO for rendering or delivery; real-time updates and reconnect behavior remain in phase 4.
- Backend unit/e2e checks, frontend lint/build, applicable database integration checks, and the two-user local smoke flow pass.

## Recovery

- Use test accounts and disposable PostgreSQL data for integration/E2E checks. Do not delete or reset retained local volumes or user records.
- If a migration appears necessary, inspect migration history and the active database before changing schema; use a forward migration and test it on a disposable database. Prefer no schema change if current `Chat`, `ChatParticipants`, and `Messages` fields suffice.
- If chat-list metadata changes an existing response, add fields without removing or renaming current fields; adjust only the new frontend consumer.
- If frontend work exposes a backend access-control gap, stop the affected flow and fix the authorization check with a regression test before continuing.
- If the phase cannot be completed without changing the duplicate-chat HTTP contract or another established API contract, document the mismatch and revise this plan before implementation.
