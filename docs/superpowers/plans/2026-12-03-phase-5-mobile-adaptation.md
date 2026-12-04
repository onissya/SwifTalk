# Phase 5: Mobile Adaptation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Adapt the completed landing, auth, messenger, conversation, and profile screens to the approved mobile compositions without adding mobile-only product features.

**Architecture:** Use CSS breakpoints and the existing App Router state. At phone widths show one messenger pane at a time and a two-link bottom navigation on the chat list; retain existing routes and state ownership.

**Tech Stack:** Next.js App Router, React, TypeScript, CSS media queries and existing design tokens.

**Prerequisites:** Phases 1–4 are implemented and reviewed; desktop, auth, conversation, and profile layouts are available.

**Spec:** `docs/superpowers/plans/2026-12-02-interface-visual-consistency.md`, Phase 5; approved Stitch mobile screens linked there.

## Global Constraints

- Preserve desktop behavior and all current auth, chat, message, theme, notification, and logout flows.
- Preserve the server-set HttpOnly session cookie and existing credentials/CSRF request flow; never expose/store JWTs in browser storage or weaken server-side authorization, CSRF, or CORS protections.
- At phone widths, do not show stories, chat archive, Favorites, or other deferred features.
- Bottom navigation has exactly two destinations: Чаты to `/chats` and Настройки to `/account`; hide it in open-chat and profile/settings views.
- Open chat remains a single-pane view with a back link; `/account` remains the full-screen profile/settings route with back navigation to `/chats`.
- Auth has desktop Stitch references only. Keep `/login` and `/register` responsive using their existing fields and behavior; registration stays a single-column, auto-height page with every field (including password confirmation), validation message, submit action, and login link reachable by vertical scrolling on short screens.
- Use initials for live users until Phase 7; no gradients, new dependencies, backend changes, or new test framework.
- Run browser checks against `http://localhost:3000` and the existing local Docker stack; if it is stopped, start with `docker compose up -d --build postgres redis backend frontend` and preserve its volumes.

## Review Focus

- 320px phone width: no horizontal scrolling, clipped controls, or unreachable actions.
- 767px/768px breakpoint: transition cleanly from one-pane mobile to the three-pane tablet layout.
- Open chat on mobile: back navigation returns to `/chats`, with no squeezed chat list behind the thread.
- `/account` on mobile: settings remain scrollable and the back action returns to chats.
- Direct navigation and refresh: existing routes still render the correct pane and navigation state.

---

### Task 1: Responsive Messenger Shell and Navigation

**Files:** Modify `frontend/app/globals.css` and `frontend/components/app-shell.tsx`; inspect `frontend/app/chats/layout.tsx`, `frontend/app/chats/page.tsx`, and `frontend/app/chats/[chatId]/page.tsx` only as needed.

**Interfaces:** Keep `AppShell({ children }: { children: React.ReactNode })`, existing route structure, and current chat/profile callbacks.

- [x] Implement the specified layout widths: at ≥1024px use a 64px rail and 340px sidebar; at 768–1023px use a 56px rail and 280px sidebar; at ≤767px show a single pane.
- [x] Add the 56px mobile top bar and 64px bottom navigation with only `/chats` and `/account`; hide bottom navigation in thread and profile/settings views.
- [x] Verify direct navigation and refresh on `/chats`, `/chats/[chatId]`, and `/account`; confirm the correct single pane/back action and bottom-navigation visibility for each route.
- [x] Verify list, open thread, profile/settings, and back navigation at 320, 390, 767, 768, 1023, 1024, and 1672px widths.

### Task 2: Mobile Screen Content

**Files:** Modify `frontend/app/globals.css`; adjust `frontend/components/chat-list.tsx`, `frontend/components/chat-view.tsx`, `frontend/components/auth-form.tsx`, `frontend/app/page.tsx`, `frontend/app/login/page.tsx`, `frontend/app/register/page.tsx`, or `frontend/app/account/page.tsx` only where existing markup lacks a needed layout hook.

**Interfaces:** Preserve all component props, API calls, fields, and route destinations. Use Phase 1 tokens and Phases 2–4 desktop styling.

- [x] Match the 390×844 chat-list, thread, and own-profile/settings compositions, including the self-profile display name, @username, email, notification control, theme selector, and logout; keep portraits as initials for live accounts. Never show the email on a public user profile.
- [x] Reflow sign-in, registration, and public landing content at 320–767px without removing fields, labels, validation, or current actions. Keep the registration card single-column and auto-height; vertical scrolling must expose password confirmation, validation feedback, submit, and the login link when the viewport shrinks or the mobile keyboard opens.
- [x] Verify `/register` at 320×568 and 390×844, `/login` at 390×844, and the auth breakpoint at 767/768px. Confirm no horizontal scrolling, clipped fields, obscured error announcements, or unreachable controls.
- [x] Check keyboard access, focus visibility, interactive target sizes, long names/previews/messages, and no horizontal overflow at all widths listed in Task 1.
- [x] Run `npm --prefix frontend run lint` and `npm --prefix frontend run build`; both must exit 0.

**Acceptance:** Messenger/profile views follow supplied mobile screens. Auth has no mobile frame, so it follows the desktop auth hierarchy while remaining usable at 320–767px; registration fields and actions remain reachable by vertical scrolling at 320×568 and 390×844. Desktop and route behavior remain intact.

## Recovery

If a breakpoint hides an existing action or route, revert only that responsive rule and retain the desktop layout and all existing user data/state.
