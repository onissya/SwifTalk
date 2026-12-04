# Phase 6 Statuses and User Experience Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete the MVP Extended features and align the shared shell with `Makets/home-menu.png` and `Makets/profile-modal.png`: typing indicators, active-chat highlighting, persisted light/dark theme, Unicode emoji, Favorites, in-app notifications, profile editing, and account settings.

**Architecture:** Reuse the authenticated shared Socket.IO provider from phase 5 and the user rooms introduced in phase 4. Persist Favorites as a distinct one-user chat with a unique owner, keep typing state temporary, and send minimal post-commit notification events to authenticated recipient user rooms. Reuse the existing account theme and `notificationsEnabled` preferences.

**Tech Stack:** NestJS 11, TypeScript, Socket.IO 4.8.3, Prisma 7, PostgreSQL 16, Next.js 16 App Router, React 19, Jest, Supertest, Docker Compose.

**Spec:** `docs/SWIFTALK-MVP-ROADMAP.md`, sections “Каким должен быть MVP”, “MVP Extended”, “Фаза 6. Статусы и пользовательский опыт”, “Что сознательно не входит в текущий MVP”, and “Target MVP”. Depends on the completed plans for phases 3, 4, and 5.

## Global Constraints

- Complete phases 3–5 and their acceptance criteria first. At implementation start, inspect their actual code and diffs and reconcile names/types before editing; do not recreate their work.
- Keep phase 6 within MVP Extended: typing indicator, active-chat highlight, light/dark theme, notification preference, Unicode emoji, Favorites, and in-app visual/sound notifications.
- Preserve the phase 4 HttpOnly-cookie Socket.IO authentication and phase 5 shared `/chats` socket. Do not expose JWTs to browser storage, query strings, or Socket.IO `auth` options.
- Validate typing events against authenticated chat membership and the socket's current chat room. Send only `{ chatId }`; never transmit the draft or message text as typing data.
- Typing state is transient and single-instance. Refresh `typing_start` every 2 seconds while typing, send `typing_stop` after 1.5 seconds of inactivity or when leaving/sending, and clear remote indicators after 5 seconds without a refresh. Rate-limit server `typing_start` to at most once per socket/chat per second.
- Keep direct-chat pair uniqueness unchanged. A Favorites chat is owned by one user, has that user as its sole participant, is unique per owner, and is created/retrieved idempotently.
- Reuse existing `User.theme` and `User.notificationsEnabled`; do not add a second notification preference or duplicate settings endpoint. `notificationsEnabled` controls both in-app visual and sound notifications.
- Treat notification preference as disabled until the authenticated user's settings have loaded. Fetch `notificationsEnabled` from `/auth/me` when the `/chats` shell mounts; re-fetch when the user re-enters `/chats` after changing account settings. Do not infer the value from local storage.
- Standard Unicode emoji must pass through the existing plain-text message flow unchanged. Keep the phase 4 message limit of 1–4000 characters and render message/notification text as escaped React text.
- Notifications are in-app only. Do not use the browser Notification API, service workers, push notifications, external sound services, or a new runtime dependency. Show a toast for a message outside the currently visible conversation; play a short local Web Audio tone only while the app window is focused. If audio is blocked by browser policy, message handling still succeeds.
- Notification delivery is best-effort after commit. A notification emission failure must not turn a persisted message into a failed send or change the existing success acknowledgement.
- Preserve existing successful message and direct-chat response contracts. Add only the explicit `ChatSummary.kind`, nullable `peer` for Favorites, and new Favorites/notification contracts listed below.
- Use fictional local test accounts and messages. Keep PostgreSQL/Redis internal to Docker; do not reset volumes or point tests at the retained demo database.
- Use a dedicated PostgreSQL database `swiftalk_phase6_test` and Redis logical database 2 for phase 6 E2E, so existing phase 1–5 test data and the retained demo database remain untouched. Run migrations against the phase 6 test database before E2E; local Compose may apply the additive migration to the demo database on normal startup. Clean only rows and keys created by the suite; do not drop or reset this database or its volume.
- Preserve unrelated phase 2–5 and worktree changes. Review staged hunks before a phase 6 commit.

## Review Focus

- A non-participant or a participant who has not joined the chat forges `typing_start`: emit no typing event and keep the authenticated socket connected; cover gateway tests in Task 1 and E2E in Task 5.
- A `typing_stop` is lost or a sender closes a tab while typing: clear the remote indicator within 5 seconds; cover the timer in the two-profile browser check in Task 5 and verify disconnect cleanup in Task 1 gateway tests.
- Two requests create the same user's Favorites chat concurrently: keep exactly one Favorites chat, preserve direct-chat uniqueness, and expose it only to its owner; cover service tests in Task 2 and E2E in Task 5.
- A message arrives before the preference request resolves, while notifications are disabled, or while its chat is visible: do not show a toast or play sound; cover recipient-only post-commit delivery in Task 4 and preference/visibility behavior in Task 5.
- Emoji sequences or HTML-like text are sent as messages: preserve Unicode in storage and display literal text without markup execution; cover persistence in Task 3 backend tests and rendering in the Task 5 browser flow.

---

## Prerequisites

- Phase 3 provides `/chats`, chat history, unread counts, the direct-chat model, and `ChatSummary`.
- Phase 4 provides authenticated message/read events, strict `ChatEventDto` validation, `RealtimeService`, and a private `user_${userId}` room per authenticated socket.
- Phase 5 provides the shared `/chats` `RealtimeProvider`, presence data in peer summaries, the room `leave_chat` contract, and an isolated E2E Compose runner. Extend these interfaces in place.
- The current code already has `User.theme`, `User.notificationsEnabled`, `ThemeProvider`, account settings, and legacy backend `typing_start`/`typing_stop` handlers. Preserve and complete these implementations rather than introducing parallel APIs.
- The frontend currently has no test runner. Do not add one in this phase; cover frontend behavior with the local two-profile browser flow and use backend unit/E2E tests for server contracts.

## Contracts

- `typing_start` / `typing_stop` request: `{ chatId: number }`; broadcast: `{ chatId: number, userId: number }`. Server silently rejects invalid, non-member, and non-joined-room requests without disconnecting the socket.
- `POST /chat/favorites` is authenticated and idempotent; it creates or returns the current user's single Favorites chat as `{ id: number }`.
- `ChatSummary` adds `kind: 'DIRECT' | 'FAVORITES'`. Direct summaries keep their existing fields and peer presence/read metadata. A Favorites summary has `peer: null`, `peerLastReadMessageId: null`, and the existing last-message/unread fields; the client renders “Избранное” from `kind` without adding a display-name field to the response.
- `message_notification`: `{ chatId: number, messageId: number, senderId: number, preview: string, createdAt: string }`. `preview` is plain text truncated to 80 Unicode code points; emit only to other chat participants' authenticated `user_${userId}` rooms and only after the message transaction commits.
- The client deduplicates notification handling by `messageId`, refreshes `getUserChats()` to reconcile unread/preview state, and suppresses the toast for the currently visible conversation. Favorites never generate notifications to the sender. The Favorites view has no peer presence/read receipt; show a saved message after the normal persistence acknowledgement.
- No browser/system notification is shown when the app is closed or the tab is backgrounded; push notifications remain out of scope.

## File Map

- `messenger-backend/prisma/schema.prisma`, new `messenger-backend/prisma/migrations/20261130120000_phase6_favorites/migration.sql`: add nullable unique `Chat.favoriteOwnerId` and its optional `User` relation; existing direct chats remain unchanged.
- `messenger-backend/src/chat/chat.controller.ts`, `src/chat/chat.service.ts`, `src/chat/chat.service.spec.ts`: authenticated idempotent Favorites creation and `ChatSummary.kind`/peer mapping.
- `messenger-backend/src/chat/chat.gateway.ts`, `src/chat/chat.gateway.spec.ts`: enforce joined-room typing authorization and server-side typing-start throttle; keep typing transient.
- `messenger-backend/src/realtime/realtime.service.ts`, `src/realtime/realtime.service.spec.ts`: typing broadcasts exclude every socket in the sender's private user room; typed message-notification broadcasts target recipient private user rooms.
- `messenger-backend/src/messages/messages.service.ts`, `src/messages/messages.service.spec.ts`: gather recipient IDs and emit minimal notification payloads only after commit.
- New `messenger-backend/test/phase6-extended.e2e-spec.ts`: guarded Favorites, typing, Unicode-message, and private notification contract checks.
- `frontend/lib/types.ts`, `frontend/lib/api.ts`, `frontend/lib/realtime.ts`: typed Favorites summary/API and typing/notification events.
- `frontend/components/realtime-provider.tsx`: extend the existing provider with typing state and authenticated message-notification handling.
- `frontend/app/chats/page.tsx`, `frontend/app/chats/[chatId]/page.tsx`, `frontend/components/chat-list.tsx`, `frontend/components/chat-view.tsx`, `frontend/app/globals.css`: Favorites creation before list loading, active-chat highlight, typing UI, Unicode message input/display, and chat styling in both themes.
- New `frontend/components/notification-center.tsx`, `frontend/lib/notifications.ts`: accessible in-app toast and local Web Audio tone.
- Existing `frontend/components/theme-provider.tsx` and `frontend/components/account-settings-form.tsx`: reuse persisted theme and notification preferences; the UI may be rearranged to fit the mockups, but the API fields and persistence remain unchanged.
- `frontend/components/app-shell.tsx`, `frontend/components/profile-modal.tsx`, `frontend/components/account-settings-form.tsx`, and `frontend/app/globals.css`: extend the Phase 4 shell/menu and profile modal to match `Makets/home-menu.png` and `Makets/profile-modal.png`; expose existing theme and notification settings, edit the display name through the existing profile API, and keep username read-only. Do not add avatar upload here; it belongs to Phase 7.
- `docker-compose.phase4-test.yml`: add an isolated `swiftalk_phase6_test` database URL and Redis logical database 2 for the phase 6 E2E runner.
- Root, backend, and frontend README files: document Favorites, typing, emoji, theme, in-app notifications, settings behavior, and the no-push boundary.

## Tasks

### Task 1: Complete typing indicators

**Files:**
- Modify/test: `messenger-backend/src/chat/chat.gateway.ts`, `src/chat/chat.gateway.spec.ts`
- Modify/test: `messenger-backend/src/realtime/realtime.service.ts`, `src/realtime/realtime.service.spec.ts`
- Modify: `frontend/components/realtime-provider.tsx`, `frontend/components/chat-view.tsx`, `frontend/lib/realtime.ts`

**Interfaces:**
- Consumes: authenticated socket user ID, phase 4 `ChatEventDto`, phase 5 shared socket and active-room join/leave operations.
- Produces: `startTyping(chatId: number): void` / `stopTyping(chatId: number): void` and the typing request/broadcast contracts above.

- [ ] **Step 1: Add gateway and realtime tests** named `rejects_typing_for_non_member_without_disconnect`, `rejects_typing_before_room_join`, `throttles_typing_start_per_socket_and_chat`, `accepts_typing_stop_immediately`, `broadcasts_typing_without_message_content`, and `does_not_echo_typing_to_senders_other_tabs`.
- [ ] **Step 2: Run the new tests** with `cd messenger-backend; npm test -- --runInBand chat.gateway.spec.ts realtime.service.spec.ts`; expect the new cases to fail before implementation.
- [ ] **Step 3: Update gateway handlers** to require authenticated membership and `client.rooms.has('chat_' + chatId)` before broadcasting. Silently reject unauthorized requests; do not disconnect a valid socket. Track last start time and active state per socket/chat, rate-limit `typing_start` to one per second, emit stop only for active state, and clear state on disconnect.
- [ ] **Step 4: Exclude the sender's other tabs from typing broadcasts** by having `RealtimeService.emitTyping(chatId: number, userId: number)` and `emitTypingStop(chatId: number, userId: number)` emit to `chat_${chatId}` except `user_${userId}`. Update the gateway calls and service tests; keep the broadcast payload `{ chatId, userId }`.
- [ ] **Step 5: Connect the shared provider** to `typing_start` and `typing_stop` broadcasts. Keep one remote expiry timer per active chat; reset it on each peer start and clear it on peer stop, room change, or after 5 seconds without refresh.
- [ ] **Step 6: Wire the composer** to send start while non-empty text is being entered, refresh start no more often than every 2 seconds, and send stop after 1.5 seconds of inactivity, on clear/send, and before leaving the room. Send only `chatId`; never send the draft.
- [ ] **Step 7: Render the typing indicator** in the active direct-chat header.
- [ ] **Step 8: Verify Task 1** with `cd messenger-backend; npm test -- --runInBand chat.gateway.spec.ts realtime.service.spec.ts`; `cd messenger-backend; npm run build`; `cd frontend; npm run lint`; and `cd frontend; npm run build`. Expect all checks to pass, sender tabs to receive no self-typing event, and remote indicators to expire after a missed stop.

### Task 2: Add one persistent Favorites chat per user

**Files:**
- Modify: `messenger-backend/prisma/schema.prisma`
- Create: `messenger-backend/prisma/migrations/20261130120000_phase6_favorites/migration.sql`
- Modify/test: `messenger-backend/src/chat/chat.controller.ts`, `src/chat/chat.service.ts`, `src/chat/chat.service.spec.ts`
- Modify: `frontend/lib/types.ts`, `frontend/lib/api.ts`, `frontend/app/chats/page.tsx`, `frontend/components/chat-list.tsx`

**Interfaces:**
- `Chat.favoriteOwnerId: number | null` is unique and relates to one `User` through the `FavoriteChatOwner` relation; `User.favoriteChat` is its optional reverse relation. A Favorites chat contains exactly one `ChatParticipants` row for its owner. Direct chats keep `favoriteOwnerId: null` and the existing `directPairKey` behavior.
- `ChatService.getOrCreateFavorite(userId: number): Promise<{ id: number }>` and authenticated `POST /chat/favorites` are idempotent, including a concurrent unique-key race.
- `ChatSummary.kind` distinguishes direct/Favorites; Favorites has `peer: null` while direct peer fields remain unchanged.

- [ ] **Step 1: Add service tests** named `creates_favorite_chat_for_owner`, `returns_existing_favorite_chat`, `concurrent_favorite_creation_returns_one_chat`, `does_not_change_direct_pair_uniqueness`, `lists_favorite_only_for_owner`, and `maps_favorite_without_peer`.
- [ ] **Step 2: Run the new tests** with `cd messenger-backend; npm test -- --runInBand chat.service.spec.ts`; expect the new feature cases to fail before implementation.
- [ ] **Step 3: Add the nullable unique owner relation** to Prisma and the additive SQL migration: add `Chat.favoriteOwnerId INTEGER`, create the unique index on it, and add its optional FK to `User.id` with `ON DELETE SET NULL ON UPDATE CASCADE`. Add `User.favoriteChat` / `Chat.favoriteOwner` using the explicit `FavoriteChatOwner` relation. Existing rows receive `NULL`; do not backfill or change their `directPairKey` values.
- [ ] **Step 4: Implement `ChatService.getOrCreateFavorite(userId)`** so the transaction creates a chat named `Избранное`, sets `favoriteOwnerId`, and adds only the owner as participant. If the transaction fails with the unique constraint targeting `favoriteOwnerId`, catch that conflict outside the transaction and read the canonical existing favorite; propagate unrelated failures. Never turn a direct chat into a Favorites chat.
- [ ] **Step 5: Add `POST /chat/favorites`** behind the existing JWT/CSRF protections. Return only `{ id }`; repeated requests return the same chat without adding participants or messages.
- [ ] **Step 6: Extend `getUserChats()`** with `kind` and favorite-owner mapping. Return Favorites with `peer: null`, `peerLastReadMessageId: null`, `unreadMessages: 0`, and its usual last message/time; exclude it from peer-presence lookup and never return it to another user.
- [ ] **Step 7: Add a Favorites API helper and list item**. On authenticated `/chats` list load, call `POST /chat/favorites` through `apiFetch` before `GET /chat/user` so every user sees the row; place “Избранное” first, display its saved-message preview, and navigate to its canonical chat ID. In the Favorites view, omit the peer typing indicator and read receipt and show a saved state after persistence.
- [ ] **Step 8: Verify Task 2** with `cd messenger-backend; npm test -- --runInBand chat.service.spec.ts`; `cd messenger-backend; npm run build`; `cd frontend; npm run lint`; and `cd frontend; npm run build`. Expect one Favorites chat per owner and unchanged direct-chat behavior.

### Task 3: Finish the phase 6 chat experience

**Files:**
- Modify: `frontend/components/app-shell.tsx`, `frontend/components/profile-modal.tsx`, `frontend/components/account-settings-form.tsx`, `frontend/components/theme-provider.tsx`, `frontend/components/chat-list.tsx`, `frontend/components/chat-view.tsx`, `frontend/app/globals.css`
- Modify/test: `messenger-backend/src/messages/messages.service.spec.ts`

**Interfaces:**
- Consumes: phase 3 message/chat contracts, phase 5 `PeerPresence`, Task 2 `ChatSummary.kind`, and the existing persisted `CurrentUser.theme`.
- Produces: the Phase 4 shell/menu and profile modal aligned with the provided mockups; active chat row marked with `aria-current="page"`; existing profile/settings controls connected to existing API and persistence; standard Unicode emoji remain plain-text message content.

- [ ] **Step 1: Add backend message tests** named `persists_unicode_emoji_sequences_unchanged` and `persists_html_like_message_content_unchanged`. Use skin-tone, variation-selector, and joined family emoji samples plus `<script>` text; assert the persisted content exactly matches each original string.
- [ ] **Step 2: Run the new message tests** with `cd messenger-backend; npm test -- --runInBand messages.service.spec.ts`; expect both persistence cases to pass because the message service stores plain text without transforming content.
- [ ] **Step 3: Update the chat list** to derive the selected chat from the current route, add a visible selected style and `aria-current`, and keep Favorites visually distinct without changing direct-chat ordering rules beyond pinning Favorites first.
- [ ] **Step 4: Extend the shell menu and profile modal** to match the menu/profile structure in the mockups: provide navigation to profile, Favorites, settings, theme toggle, and logout; display name, read-only username, and Phase 5 presence; open/close the modal accessibly and retain a clear route back to chats. Keep layout responsive and avoid enabling controls that have no implemented action.
- [ ] **Step 5: Connect existing profile/settings behavior.** Allow display-name editing through the existing authenticated profile update API; keep username read-only because the current API does not support username changes. Expose `notificationsEnabled` and theme preferences using the existing settings endpoint and persistence; do not add fields, endpoints, or a second source of state.
- [ ] **Step 6: Apply the existing theme to shell and chat UI.** Use root theme tokens and `ThemeProvider` state for menu, profile modal, selected rows, typing text, message bubbles, inputs, and focus states. Keep contrast readable in both themes and preserve saved preference across reload.
- [ ] **Step 7: Preserve Unicode message content** through the normal composer, Socket.IO acknowledgement, broadcast, and history display. Keep plain-text React rendering and the existing 1–4000 character validation. Do not add an emoji picker or package; support the operating system's standard emoji keyboard/input.
- [ ] **Step 8: Verify Task 3** with `cd messenger-backend; npm test -- --runInBand messages.service.spec.ts`; `cd messenger-backend; npm run build`; `cd frontend; npm run lint`; and `cd frontend; npm run build`. Expect the Unicode/literal-text checks, shell actions, and existing preference persistence to pass.

### Task 4: Add private in-app message notifications

**Files:**
- Modify/test: `messenger-backend/src/messages/messages.service.ts`, `src/messages/messages.service.spec.ts`
- Modify/test: `messenger-backend/src/realtime/realtime.service.ts`, `src/realtime/realtime.service.spec.ts`
- Create: `frontend/components/notification-center.tsx`, `frontend/lib/notifications.ts`
- Modify: `frontend/components/realtime-provider.tsx`, `frontend/lib/realtime.ts`, `frontend/lib/types.ts`, `frontend/app/chats/layout.tsx`

**Interfaces:**
- `MessageNotification = { chatId: number; messageId: number; senderId: number; preview: string; createdAt: string }`.
- `RealtimeService.emitMessageNotification(recipientUserIds: number[], notification: MessageNotification): void` sends the event to each recipient's authenticated `user_${userId}` room.
- `notificationsEnabled` from `getCurrentUser()` controls both toast and sound. No new HTTP preference is added.

- [ ] **Step 1: Add message-service tests** named `notifies_other_chat_participants_after_commit`, `does_not_notify_sender`, `does_not_notify_on_failed_message_transaction`, `does_not_fail_send_when_notification_emit_fails`, `truncates_preview_by_unicode_code_point`, and `does_not_notify_for_single_participant_favorites`. Assert the full message body is not included in the notification payload.
- [ ] **Step 2: Run the new notification tests** with `cd messenger-backend; npm test -- --runInBand messages.service.spec.ts`; expect them to fail before implementation.
- [ ] **Step 3: Build notification recipients with message persistence** in `MessagesService.createMessage`. Select chat participant IDs in the same transaction as the persisted message, exclude the sender, and return them with the transaction result.
- [ ] **Step 4: Emit only after commit**: normalize preview whitespace, truncate to 80 Unicode code points, and attempt the notification as best-effort. Contain notification emission errors so the already-persisted message still returns its existing success acknowledgement. Keep the existing `new_message` room broadcast and acknowledgement behavior unchanged.
- [ ] **Step 5: Add and test `RealtimeService.emitMessageNotification`** to broadcast only to the recipients' private user rooms. Preserve per-chat `new_message` room delivery; do not broadcast private message data to every authenticated socket.
- [ ] **Step 6: Add `NotificationCenter`** to the `/chats` layout. Subscribe through the shared provider, deduplicate by `messageId`, refresh `getUserChats()` to reconcile preview/unread state, and show an accessible, theme-aware toast only after the authenticated user's preference has loaded and is enabled, and when the target conversation is not currently visible. Clicking the toast opens that chat; dismissing it does not mark messages read.
- [ ] **Step 7: Add a short local Web Audio tone** for an enabled toast while the app window is focused. Catch unsupported/blocked audio without failing message handling. Render preview with normal escaped React text; do not use browser/system notification APIs or send a sound for a message in the visible active chat.
- [ ] **Step 8: Verify Task 4** with `cd messenger-backend; npm test -- --runInBand messages.service.spec.ts realtime.service.spec.ts`; `cd messenger-backend; npm run build`; `cd frontend; npm run lint`; and `cd frontend; npm run build`. Expect notification recipient and post-commit tests plus frontend checks to pass.

### Task 5: Verify phase 6 and document the local demo

**Files:**
- Create: `messenger-backend/test/phase6-extended.e2e-spec.ts`, guarded by `PHASE6_TEST_DATABASE_URL`
- Modify: `docker-compose.phase4-test.yml` to set `PHASE6_TEST_DATABASE_URL`
- Update: root, backend, and frontend README files
- Manual verification: local Compose browser flow using two test accounts

**Interfaces:**
- The E2E runner uses PostgreSQL database `swiftalk_phase6_test` and Redis logical database 2. It never flushes Redis, resets a volume, or connects tests to another phase's or the demo database.
- The E2E suite uses authenticated cookie clients and asserts Favorites ownership, typing room authorization/events, Unicode message persistence, and recipient-only post-commit notification delivery.

- [ ] **Step 1: Add guarded E2E cases** named `creates_and_reuses_owner_favorites_chat`, `denies_favorite_chat_to_non_owner`, `broadcasts_typing_only_to_joined_chat_members`, `persists_unicode_message_text`, and `sends_private_notification_after_commit`. Skip when `PHASE6_TEST_DATABASE_URL` is absent; when present, require database name `swiftalk_phase6_test` and require `REDIS_URL` to select logical DB 2. Assign the guarded URL to `DATABASE_URL` before importing `AppModule`, and clean up only test-owned rows and keys.
- [ ] **Step 2: Update the Compose test runner** to set `PHASE6_TEST_DATABASE_URL` and `DATABASE_URL` to `postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@postgres:5432/swiftalk_phase6_test?schema=public` and `REDIS_URL=redis://redis:6379/2`; map the existing `PHASE4_TEST_JWT_SECRET` and `PHASE4_TEST_CSRF_SECRET` to `JWT_SECRET` and `CSRF_SECRET` and publish no ports.
- [ ] **Step 3: Prepare the isolated database.** Start internal PostgreSQL/Redis; check `pg_database` for the exact name `swiftalk_phase6_test` and run `createdb -U "$POSTGRES_USER" swiftalk_phase6_test` inside the Postgres container only when that database is absent. Do not treat a connection failure as “database absent.”
- [ ] **Step 4: Apply migrations to the isolated database** with `docker compose --profile phase4-test -f docker-compose.yml -f docker-compose.phase4-test.yml run --rm backend-test npx prisma migrate deploy`. Confirm the runner's `DATABASE_URL` resolves only to `swiftalk_phase6_test`; do not drop/reset databases or volumes.
- [ ] **Step 5: Run backend unit/build/lint checks** with `cd messenger-backend; npm test -- --runInBand chat.gateway.spec.ts chat.service.spec.ts messages.service.spec.ts realtime.service.spec.ts`; `cd messenger-backend; npm run build`; and `cd messenger-backend; npm exec -- eslint "src/**/*.ts" "test/**/*.ts"`. Omit `--fix` because the existing backend lint script auto-edits files.
- [ ] **Step 6: Run only the phase 6 E2E suite** with `docker compose --profile phase4-test -f docker-compose.yml -f docker-compose.phase4-test.yml run --rm backend-test npm run test:e2e -- --runInBand phase6-extended.e2e-spec.ts`; expected: the guard accepts only `swiftalk_phase6_test` and Redis DB 2.
- [ ] **Step 7: Validate the Compose files** with `docker compose config` and `docker compose --profile phase4-test -f docker-compose.yml -f docker-compose.phase4-test.yml config`; confirm no test ports are published and the backend test target retains Jest and `socket.io-client`.
- [ ] **Step 8: Start the demo stack** with `docker compose up -d --build postgres redis backend frontend`; confirm the additive Favorites migration applies without deleting existing users, chats, messages, or Docker volumes.
- [ ] **Step 9: Run the two-profile browser flow** using fictional local accounts: verify light/dark preference persists after reload; active chat highlight follows navigation; typing appears and clears after inactivity/route change; emoji remains intact after send/reload; HTML-like message text displays literally; Favorites is unique and survives reload; received messages in another chat update unread state and show one toast. To check the preference-load race, throttle the recipient profile's `/auth/me` request and deliver a message before it resolves; confirm no toast or sound appears until the setting loads. Then disable notifications and confirm neither appears; confirm no browser push/system notification appears.
- [ ] **Step 10: Document** the user-facing phase 6 behavior, persisted settings, notification toggle semantics, Favorites behavior, and the absence of browser push notifications.
- [ ] **Step 11: Review the diff** against the plan and pre-phase worktree state. Confirm direct-chat APIs and message acknowledgements remain compatible, phase 6 adds only the Favorites-owner schema migration, and no phase 7 attachment, phase 8 scaling, browser/system Notification API, service worker, push handler, external sound service, or new runtime dependency was added.
- [ ] **Step 12: Commit only phase 6-owned changes** after reviewing staged diffs; preserve earlier-phase work in shared files and lockfiles.

## Completion Criteria

- Typing is visible only to joined chat members, stops on inactivity/route changes, and never transmits draft text.
- The selected chat is accessible and visually distinct in both light and dark themes; saved theme preference remains the existing account setting.
- Standard Unicode emoji persist and render unchanged as plain text under the existing message-length rules.
- Each user has at most one owner-only Favorites chat; saved messages persist through the existing chat/message pipeline and direct chats remain unique.
- Authenticated recipients receive minimal post-commit in-app notification events; sender and Favorites receive none. The existing setting controls both visual toast and sound; active-chat duplicates are suppressed.
- No browser push/system notification, new runtime dependency, or new notification preference field is introduced.
- Backend unit/E2E tests, frontend lint/build, test Compose validation, migration checks, and the two-profile local browser flow pass.

## Recovery

- The Favorites migration is additive. If application rollback is needed, revert the app code without dropping `favoriteOwnerId` or changing existing direct chats.
- If concurrent Favorite creation returns a unique conflict, read and return the canonical owner's existing chat; never create a second chat or rewrite `directPairKey`.
- If a typing stop is missed, let the client-side five-second timeout clear the indicator; do not persist typing state in PostgreSQL or Redis.
- If notification delivery fails after commit, keep the message persisted and successfully acknowledged; recover chat preview/unread state from `GET /chat/user` and HTTP history. Never roll back or resend a committed message because a toast failed.
- If saved theme or notification preference differs after reload, treat `/auth/me` as authoritative and repair the existing provider/settings integration rather than adding localStorage state.
