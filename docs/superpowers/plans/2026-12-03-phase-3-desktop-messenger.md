# Phase 3: Desktop Messenger and Profile Dialog Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Align the desktop chat shell, chat list, and profile dialog with the approved Stitch concept while retaining existing messaging and account behavior.

**Architecture:** Restyle the existing `AppShell`, `ChatList`, and `ProfileModal`. Reuse the current account settings state/API in the profile dialog by extending `AccountSettingsForm` with the agreed page/profile variant, leaving the account route functional.

**Tech Stack:** Next.js App Router, React, TypeScript, existing CSS tokens, REST and Socket.IO clients unchanged.

**Prerequisites:** Phases 1 and 2 are implemented and reviewed; shared controls and auth/landing styling are available.

**Spec:** `docs/superpowers/plans/2026-12-02-interface-visual-consistency.md`, Phase 3; approved Stitch desktop chat and profile screens linked there.

## Global Constraints

- Keep existing routes, API shapes, server-set HttpOnly cookie authentication, credentials/CSRF request flow, Socket.IO events, logout, search, chat navigation, and preference persistence unchanged. Never expose/store JWTs in browser storage or weaken CSRF/CORS or server-side authorization.
- Use solid colors only. Do not show Favorites or other deferred controls as clickable placeholders.
- Keep the theme control in profile/account settings; do not add it to the side menu.
- Do not assign generated concept portraits to live accounts; render current initials because user DTOs have no photo URL.
- Do not add API endpoints, backend changes, dependencies, or a frontend test framework.
- Preserve unrelated worktree changes; do not stage or commit files.
- Run browser checks against `http://localhost:3000` and the existing local Docker stack; if it is stopped, start with `docker compose up -d --build postgres redis backend frontend` and preserve its volumes.

## Review Focus

- Empty versus populated chat lists: preserve the existing empty/loading/error states and avoid inert rows.
- Long names and previews: truncate within the chat row without widening the three-column layout.
- Preference changes: persist through existing APIs and update the current theme without duplicate state paths.
- Unauthenticated access: retain existing route/auth behavior; do not expose private account actions.
- Dialog keyboard use: initial focus, Tab containment, Escape/backdrop close, and focus restoration remain usable.

---

### Task 1: Desktop Shell and Chat List

**Files:** Modify `frontend/app/globals.css`, `frontend/components/app-shell.tsx`, `frontend/components/chat-list.tsx`, and `frontend/components/user-search.tsx` only as needed for the shell/sidebar composition.

**Interfaces:** Preserve `AppShell({ children }: { children: React.ReactNode })`, existing chat/user types and data calls, and all navigation destinations.

- [x] Match the 1672×941 three-column composition: 64px navigation rail, 340px chat sidebar, flexible conversation pane with its header/surface, search, selected row, separators, and spacing.
- [x] Restyle existing rows with initials avatars, name, preview, timestamp, unread count, hover and selected states; keep variable-length content constrained to its column.
- [x] With two local accounts registered through `/register`, verify authenticated/unauthenticated, empty/populated list, search results, selected chat, and long display name/preview in the browser; open a direct chat from the second user's public profile to populate the list.
- [x] Run `npm --prefix frontend run lint` and `npm --prefix frontend run build`; both must exit 0.

### Task 2: Profile Dialog and Shared Account Settings

**Files:** Modify `frontend/components/profile-modal.tsx`, `frontend/components/account-settings-form.tsx`, `frontend/app/globals.css`; inspect `frontend/app/account/page.tsx` without changing its route contract.

**Interfaces:** Implement `export function AccountSettingsForm({ initialUser, variant = "page" }: { initialUser?: CurrentUser; variant?: "page" | "profile" })`. Initialize its user state from `initialUser` when supplied; otherwise load `/auth/me`. `ProfileModal` passes its `user` as `initialUser`, so the profile variant skips a redundant `/auth/me` request. The page variant keeps name/theme/notifications/logout; the profile variant shows theme/notifications/logout. Both variants use the same `/users/me` save and `/auth/logout` flows.

- [x] Restyle the own-profile dialog over a dimmed messenger backdrop with display name, @username, the current user's email, initials avatar, settings controls, logout, and close action. Show email only in this authenticated self-profile surface, never in a public profile.
- [x] Reuse one save/logout implementation; verify profile variant does not issue a redundant `/auth/me` request and page variant still loads the account route.
- [x] Verify changing theme and notifications in the dialog and `/account`, close/reopen the dialog and reload to confirm current values, then restore the test account's original values.
- [x] Verify focus behavior, Escape/backdrop close, trigger focus restoration, logout, initials fallback, and self-profile-only email visibility; keep portrait-edit and Favorites controls absent until their roadmap phases.
- [x] Run `npm --prefix frontend run lint` and `npm --prefix frontend run build`; both must exit 0.

**Acceptance:** Desktop surfaces match the Stitch concept at 1672×941; account preferences use one existing persistence path, and all current shell/dialog behaviors remain intact.

## Recovery

If a route or existing behavior regresses, revert only Phase 3-owned UI edits. Do not alter API contracts, delete data, reset volumes, or discard unrelated worktree changes.
