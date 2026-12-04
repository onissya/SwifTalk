# Phase 6: Visual, Accessibility, and Behavior Review Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Verify the completed UI against the approved Stitch concept, accessibility requirements, responsive widths, and existing local app behavior; fix only defects within this visual work.

**Architecture:** Run existing frontend checks and browser-based manual checks against the local Docker stack. Keep captures outside the repository and constrain any fixes to the files in the UI plan.

**Tech Stack:** Existing Next.js lint/build scripts, Docker Compose stack, browser developer tools, screen reader/keyboard checks.

**Prerequisites:** Phases 1–5 are implemented and reviewed; the local two-user chat flow is available.

**Spec:** `docs/superpowers/plans/2026-12-02-interface-visual-consistency.md`, Phase 6; approved desktop/mobile Stitch screens linked there.

## Global Constraints

- Do not add product features, backend changes, endpoints, dependencies, or a frontend test framework during review.
- Preserve the server-set HttpOnly session cookie and existing credentials/CSRF request flow; never expose/store JWTs in browser storage or weaken server-side authorization, CSRF, or CORS protections.
- Use fabricated local test accounts/messages; do not use real user content or reset/delete Docker volumes.
- Do not commit or stage files; report the final diff and check results for user review.
- No gradients; no inert controls; live avatars remain initials until Phase 7.
- Fix only concrete defects owned by the visual implementation plan; preserve unrelated worktree changes.

## Review Focus

- Desktop reference 1672×941 and mobile reference 390×844: compare against the exact Stitch screen IDs in the main plan's Spec; allow only the documented roadmap deferrals (Favorites, attachments, portrait/edit, real presence). Mobile auth, landing, standalone `/account`, and public-user profile have no dedicated frames and are reviewed against shared tokens and adjacent approved screens.
- Intermediate widths 320, 768, and 1023px: check responsive transitions, clipping, and horizontal overflow. At 320×568 and 390×844, the registration page must scroll vertically and keep confirmation, errors, submit, and login link reachable when viewport height is reduced by the mobile keyboard.
- Keyboard/screen-reader use: check focus order, accessible icon names, dialog behavior, and visible focus indicators.
- Contrast and themes: verify normal text ≥4.5:1 and large text/non-text controls ≥3:1 in both saved themes.
- Long content and missing photos: check 32-character username, 80-character display name, 4,000-character message, long preview, and initials fallback.

---

### Task 1: Visual and Responsive Comparison

**Files:** Review the UI File Map in the main plan; modify only concrete defects in those files. Store screenshots/captures outside the repository.

**Interfaces:** No API, component, or route changes. Use the existing local Docker services and test accounts.

- [ ] Open the local app at `http://localhost:3000`; compare desktop sign-in/registration/chat/profile and mobile chat-list/thread/own-profile captures with their exact Stitch frames at 1672×941 or 390×844. Treat only the documented roadmap deferrals as allowed differences. Check mobile auth, landing, standalone `/account`, and public-user profile against shared tokens and adjacent approved screens because none has a dedicated Stitch frame. At 320×568 and 390×844, inspect `/register` with a reduced viewport/mobile keyboard and verify password confirmation, validation/API errors, submit, and login link remain reachable by vertical scrolling.
- [ ] Inspect 320px, 768px, and 1023px layouts for overflow, clipped controls, and incorrect pane/navigation state; fix only confirmed defects.
- [ ] Verify both themes, stored preference persistence, text/control contrast thresholds, keyboard navigation, screen-reader names/roles for icon controls, and profile dialog focus containment/dismissal/restoration.
- [ ] Exercise the specified long username, display name, message, and preview; confirm layout stays within viewport and missing photo URLs show initials.
- [ ] Confirm the current user's email appears only on own-profile/account surfaces and is absent from the public-user profile.

### Task 2: Existing Behavior and Final Repository Review

**Files:** Review `frontend/app/**`, `frontend/components/**`, and the UI plan File Map; no backend or Docker file changes are allowed in this task.

**Interfaces:** Existing auth, REST, CSRF, Socket.IO, preference, and route contracts remain unchanged.

- [ ] Run `npm --prefix frontend run lint` and `npm --prefix frontend run build`; both must exit 0.
- [ ] If Docker services are stopped, start with `docker compose up -d --build postgres redis backend frontend`; do not remove or reset volumes. Run a two-user local smoke flow for auth, send/delivery/read receipts, profile/settings save, logout, and restored preferences.
- [ ] Run `rg -n -i -e linear-gradient -e radial-gradient -e conic-gradient frontend`; expected result is no matches. Inspect changed SVG/image fills and `background-image` declarations manually; no gradient UI is allowed.
- [ ] Review the final diff against the starting worktree state; confirm no backend/API changes, deferred features, unrelated staging, or screenshots were added.

**Acceptance:** Visual references, responsive behavior, accessibility, contrast, existing local app flows, lint/build, and no-gradient checks all pass. Remaining mismatches or unverified behaviors are listed explicitly.

## Recovery

For a failed check, fix the smallest plan-owned UI defect and rerun that check plus lint/build. If a fix affects an existing route or message/account behavior, revert only that fix. Never reset the repository or Docker data volumes.
