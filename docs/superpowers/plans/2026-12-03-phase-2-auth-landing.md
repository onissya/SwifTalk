# Phase 2: Landing, Sign-In, and Registration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Match sign-in and registration to their approved Stitch frames and bring the public landing into the shared visual system while preserving current auth/search behavior.

**Architecture:** Reuse `AuthForm` and `UserSearch`, applying Phase 1 tokens in global CSS. Keep the existing App Router routes and API calls; make no auth or API changes.

**Tech Stack:** Next.js App Router, React, TypeScript, Tailwind CSS 4, existing CSS tokens.

**Prerequisites:** Phase 1 is implemented and reviewed; `--font-inter` and the shared light/dark tokens are available.

**Spec:** `docs/superpowers/plans/2026-12-02-interface-visual-consistency.md`, Phase 2; approved Stitch screens linked there.

## Global Constraints

- Preserve `/`, `/login`, and `/register`, their signed-in/signed-out destinations, auth payloads, validation, and error handling.
- Preserve cookie authentication: the session remains in the server-set HttpOnly cookie; keep the CSRF token in module memory and retain the current credentials/request flow. Never expose/store JWT or session tokens in localStorage or sessionStorage, and do not weaken CSRF/CORS or rely on client-only authorization.
- Use the Phase 1 tokens and solid fills; no gradients or new dependencies.
- Keep existing email, password, confirmation, autocomplete, and role="alert" behavior; do not add fields or auth features.
- Registration has no mobile Stitch frame. Derive its mobile layout from the desktop registration frame and current form: keep all fields, including the existing confirmation-password field omitted from the mockup, in a single-column, auto-height page with vertical scrolling; do not hide fields or use a fixed-height form.
- Do not add a frontend test framework. Use existing lint/build and browser flows with local test accounts.
- Preserve all unrelated worktree changes; do not stage or commit files.
- Run browser checks against `http://localhost:3000` and the existing local Docker stack; if it is stopped, start with `docker compose up -d --build postgres redis backend frontend` and preserve its volumes.

## Review Focus

- Empty or malformed form values: existing client validation and server errors remain visible and associated with the form.
- Duplicate/invalid registration and incorrect login: API errors remain readable; submitting state prevents repeated submits.
- Maximum-length email (254 characters), username (32 characters), display name (80 characters), and a 72-character ASCII password (the current bcrypt byte limit): fields remain inside the card without horizontal overflow.
- 320–390px viewport and short 568px height: controls remain visible, usable, and vertically reachable without horizontal scroll. Stitch provides desktop auth frames only, so mobile is responsive verification against the desktop form hierarchy rather than a comparison to a mobile frame; verify the form remains scrollable when the virtual keyboard reduces available height.
- Signed-in versus signed-out landing: each existing route link still leads to its current destination.

---

### Task 1: Sign-In and Registration Screens

**Files:** Modify `frontend/components/auth-form.tsx` and `frontend/app/globals.css`; inspect `frontend/app/login/page.tsx` and `frontend/app/register/page.tsx` only if layout cannot be achieved through existing classes.

**Interfaces:** Keep `AuthForm({ mode }: { mode: "login" | "register" })`, the existing endpoints, field names, and route destinations. Normalize one optional leading `@` from the entered username before sending it so stored usernames match the search and display format. Consume Phase 1 CSS tokens.

- [x] Compare the existing form fields and labels with the Stitch sign-in and registration screens; list current fields and states before styling.
- [x] Restyle the card hierarchy, spacing, typography, input boundaries, and solid primary action using shared tokens; keep all form fields and validation behavior.
- [x] At widths ≤767px, keep `/register` as a single-column, auto-height card within 16px side gutters; use normal page vertical scrolling, not an inner fixed-height scroller. Preserve all current fields (including confirmation password), labels, errors, submit action, and login link; keep controls at least 44px high and prevent horizontal overflow. Reduce vertical gaps on short phone viewports while retaining normal page scroll where the complete form cannot fit.
- [x] Check `/login` and `/register` at 1672×941; check `/login` at 390×844 and `/register` at 320×568 and 390×844. With the viewport height reduced, verify confirmation, validation/API errors, submit, and login link are reachable by scrolling. Also verify successful login to `/chats`, successful registration to `/login`, duplicate registration, password mismatch, disabled/submitting state, and Review Focus maximum lengths.
- [x] Run `npm --prefix frontend run lint` and `npm --prefix frontend run build`; both must exit 0.

### Task 2: Public Landing and Username Search

**Files:** Modify `frontend/app/globals.css` and `frontend/components/user-search.tsx`; modify `frontend/app/page.tsx` only if existing structure lacks a styling hook.

**Interfaces:** Keep `UserSearch({ compact = false }: { compact?: boolean })`, search API, result links, and signed-in/signed-out destinations unchanged.

- [x] Restyle the existing landing content, brand, search field/results, and actions to share the concept palette, typography, and solid button states; preserve its current structure because Stitch has no dedicated landing screen.
- [x] Trim and validate the search term locally; ignore results from earlier overlapping searches.
- [x] Verify empty search, matching users, no results, API error, and opening a result at `/users/[username]` with a local test account at 1672×941 and 390×844.
- [x] Confirm the landing routes correctly for signed-in and signed-out sessions and has no horizontal overflow.
- [x] Run `npm --prefix frontend run lint` and `npm --prefix frontend run build`; both must exit 0.

**Acceptance:** Sign-in and registration match their approved desktop frames; mobile auth remains usable at 320–390px without a mobile frame, with no horizontal overflow and every registration field/action reachable by vertical scrolling at short viewport heights. The public landing follows shared tokens without claiming a dedicated-frame match. Auth/search behavior and cookie/CSRF protections remain unchanged; lint/build pass.

## Recovery

If an existing auth/search flow regresses, revert only the Phase 2-owned style or markup adjustment and preserve the original handlers, route contracts, and unrelated worktree changes. Do not reset the database or Docker volumes.
