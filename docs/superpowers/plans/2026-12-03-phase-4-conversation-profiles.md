# Phase 4: Conversation, Account, and User Profile Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bring the conversation, standalone account page, and public user profile into the shared Stitch visual style without changing their data or realtime behavior.

**Architecture:** Restyle the existing `ChatView`, `AccountSettingsForm`, and `UserProfile` using Phase 1 tokens and the shared components from earlier phases. Preserve all route, REST, and Socket.IO interfaces.

**Tech Stack:** Next.js App Router, React, TypeScript, existing CSS tokens, REST and Socket.IO clients.

**Prerequisites:** Phases 1–3 are implemented and reviewed; the shared account-settings variants from Phase 3 exist.

**Spec:** `docs/superpowers/plans/2026-12-02-interface-visual-consistency.md`, Phase 4; approved Stitch conversation/profile screens linked there.

## Global Constraints

- Preserve message ordering/recovery, sending, read receipts, REST and Socket.IO contracts, current account save behavior, and navigation.
- Preserve the server-set HttpOnly session cookie and existing credentials/CSRF request flow; never expose/store JWTs in browser storage or weaken server-side authorization, CSRF, or CORS protections.
- Render user and message text through normal React text nodes; do not introduce raw HTML rendering.
- No attachment behavior, photo upload, presence, typing indicators, or other deferred roadmap features.
- Keep initial avatars until Phase 7 provides real photo data; do not use concept portraits for live accounts.
- Keep the peer's presence placeholder distinct from Socket.IO connection status until product roadmap Phase 5 provides real presence data.
- No new dependencies, backend changes, or frontend test framework; preserve unrelated worktree changes.
- Run browser checks against `http://localhost:3000` and the existing local Docker stack; if it is stopped, start with `docker compose up -d --build postgres redis backend frontend` and preserve its volumes.

## Review Focus

- Reconnected or recovered history: visual changes do not alter message merge/order or recovery behavior.
- Long message bodies and usernames: text wraps/truncates within its own surface without horizontal overflow.
- Empty/loading/error history: each existing state remains visible and readable.
- Absent avatar URL: initials remain the fallback for current and public users.
- Unavailable attachment action: hide any nonfunctional control; do not imply upload works.

---

### Task 1: Conversation Header, History, and Composer

**Files:** Modify `frontend/components/chat-view.tsx` and `frontend/app/globals.css`; inspect `frontend/app/chats/[chatId]/page.tsx` only if a styling hook is missing.

**Interfaces:** Keep `ChatView({ chatId: string })`, `ChatMessage`, `ChatSummary`, REST functions, and existing `createRealtimeSocket`, `joinChat`, `readMessages`, and `sendMessage` flows unchanged.

- [x] Match the Stitch conversation header, incoming/outgoing message surfaces, timestamps, existing delivery/read indicators, history spacing, and composer using solid tokens.
- [x] Keep text input and emoji keyboard support; do not implement attachments. Hide any existing attachment button that has no working action; the current composer has no attachment control.
- [x] With two local test accounts and a direct chat, verify history loading, message sending and live delivery, reconnect recovery, read receipts, and an invalid-chat error state.
- [x] Enter a 4,000-character draft and confirm it does not cause horizontal page overflow at the desktop viewport.
- [x] Verify pagination with 21 persisted messages, the empty conversation state, and sending/reloading a persisted 4,000-character message without horizontal overflow.
- [x] Run `npm --prefix frontend run lint` and `npm --prefix frontend run build`; both must exit 0.

### Task 2: Standalone Account and Public User Profile

**Files:** Modify `frontend/components/account-settings-form.tsx`, `frontend/components/user-profile.tsx`, and `frontend/app/globals.css`; inspect `frontend/app/account/page.tsx` and `frontend/app/users/[username]/page.tsx` only as needed.

**Interfaces:** Preserve `AccountSettingsForm` variants defined in Phase 3, `UserProfile({ username }: { username: string })`, current DTOs, and current profile-to-chat navigation.

- [x] Match the account and public profile identity blocks, initials avatar, fields, theme and notification controls, save feedback, and logout to the approved component style. The current user's email may appear on their own account/profile only; never expose it on the public profile, which has no dedicated Stitch frame.
- [x] Reuse the same account form logic used by the profile dialog; do not add another persistence path or a portrait-edit affordance.
- [x] Verify account preferences persist after reload, restore the original theme/notification settings and display name, and confirm the public profile has no email and links to the existing chat.
- [x] Confirm initials are displayed for accounts without a profile photo and a long display name does not cause horizontal page overflow at the desktop viewport.
- [x] Verify account loading and unauthenticated states, logout, public-user loading/error and unauthenticated sign-in link, save-error feedback, and a username at exactly 32 characters.
- [x] Run `npm --prefix frontend run lint` and `npm --prefix frontend run build`; both must exit 0.

**Acceptance:** Conversation and profile screens match the concept while existing message, account, and navigation behavior remains unchanged.

## Recovery

If a realtime or account flow regresses, revert only Phase 4-owned presentation changes and preserve existing handlers, API contracts, stored preferences, and unrelated worktree changes.
