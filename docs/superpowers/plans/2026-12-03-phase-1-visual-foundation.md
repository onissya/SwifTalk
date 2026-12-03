# Phase 1: Shared Visual Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Apply the approved shared typography, color, spacing, shape, and focus foundation without changing screen layouts or application behavior. This phase is complete; checked steps are the implementation record and are not pending work.

**Architecture:** Load the shared Inter font in the root Next.js layout and define semantic light/dark design tokens in global CSS. Keep current theme selection and component interfaces unchanged.

**Tech Stack:** Next.js App Router, React, TypeScript, `next/font/google`, Tailwind CSS 4, CSS custom properties, existing frontend lint/build scripts.

**Spec:** Phase 1 of `docs/superpowers/plans/2026-12-02-interface-visual-consistency.md` and the approved UI constraints in `docs/SWIFTALK-MVP-ROADMAP.md`.

## Global Constraints

- Preserve `ThemeProvider`, metadata, `lang="ru"`, existing routes, component structure, and theme persistence.
- Keep the semantic light/dark values and solid fills from the main UI plan; do not introduce gradients or new dependencies.
- Do not alter layout dimensions, application behavior, API/security controls, or unrelated working-tree changes.
- Do not add a frontend test framework; use existing lint/build scripts.

## Review Focus

- Latin and Cyrillic glyphs: Inter loads with both subsets and remains the body sans-serif.
- Light/dark mode: both semantic token sets resolve under the existing `data-theme` behavior.
- Control boundaries and focus: interactive borders use the control token; visible focus and 44×44px touched icon targets remain usable.
- Layout and behavior: font/token changes do not alter route, theme, or page-layout behavior.
- Solid styling and build: no gradient is introduced, and existing lint/build commands pass.

---

## File Map

`frontend/app/layout.tsx` loads Inter and retains root metadata/provider setup. `frontend/app/globals.css` defines semantic color, typography, spacing, radius, shadow, focus, and font tokens. `frontend/components/icons.tsx` already uses consistent stroke icons and is changed only if a concrete mismatch is found.

**Interfaces:** The root layout exposes `--font-inter`; global styles and Tailwind's `font-sans` use it. Existing light/dark theme switching remains driven by `data-theme`. Existing components keep their current APIs and use the shared semantic tokens.

## Steps

- [x] Replace Geist with Inter in `frontend/app/layout.tsx`; load Latin and Cyrillic subsets, expose `--font-inter`, and preserve metadata, `lang="ru"`, and `ThemeProvider`.
- [x] In `frontend/app/globals.css`, set the exact light and dark color tokens in the UI roadmap. Keep decorative divider colors separate from interactive control borders; use the control-border token for form fields and outlined controls.
- [x] Add the specified typography and spacing tokens, 8px control radius, 12px surface and message radii, and elevated shadow token. Use the body, label, metadata, and section-heading tokens in their shared rules; update existing radius references to semantic tokens without changing layout dimensions.
- [x] Point Tailwind's `font-sans` and the body font at Inter; remove the unused Geist Mono setup after confirming there are no consumers.
- [x] Keep the existing 44px minimum button height and 2px `:focus-visible` ring with 2px offset; make any icon-only target touched by this phase at least 44×44px.
- [x] Review the diff to confirm no route, component API, theme persistence, layout, or unrelated file changed. Confirm no gradients were introduced.
- [x] Run `npm --prefix frontend run lint` and `npm --prefix frontend run build`; both must exit 0.

## Acceptance

- Inter loads with Latin and Cyrillic glyphs and is the shared sans-serif font.
- Light and dark semantic tokens match the approved values, including separate divider and control-border tokens.
- Existing theme switching, component structure, and page layouts remain intact.
- Focus rings and icon-only targets meet the specified dimensions; no gradients are present.
- Frontend lint and production build pass.

## Recovery

If lint/build or a current route fails, inspect only the Phase 1 diff and correct or revert only the Phase 1-owned lines in `layout.tsx` and `globals.css`. Preserve the existing worktree changes and do not reset or clean the repository.
