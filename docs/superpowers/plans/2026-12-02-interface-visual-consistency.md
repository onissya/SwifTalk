# SwifTalk Stitch Design Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (- [ ]) syntax for tracking.

**Goal:** Align SwifTalk's existing frontend layout and visual style with the approved Stitch concept on desktop and mobile while preserving current application behavior and roadmap feature boundaries.

**Architecture:** Keep the existing Next.js App Router pages and React components. Load Inter through the root layout, establish shared visual tokens in CSS, and restyle existing auth, messenger, chat, profile, and account components in place. Reuse the account-settings behavior in the profile surface. The current API has no avatar URL, so live accounts retain initials until the roadmap photo phase.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, Tailwind CSS 4 already configured in the frontend, CSS custom properties, existing npm run lint and npm run build scripts.

**Spec:** Approved Stitch concept, [SwifTalk — Telegram-inspired concept](https://stitch.withgoogle.com/projects/6896453734602387174). Use these exact screens to avoid similarly titled older variants: desktop chat `66a79759f2794ab78a05a29d89d6323c`, own profile `8cedfb2a81864254a0731ad69997fc54`, sign-in `6d8e4ec6b8ab46ecb03a00cbe0fcabf2`, registration `07ce756fc8da44099e8ca6039ac65357`, mobile chat list `00909ae31f5442ac91b3e0b091df8ca1`, mobile thread `987b1eae4c5d481a9bb02ce5918e51a6`, and mobile own profile `6b5dfe6350ca4d1fa1757bdecca000e3`. Their downloaded reference screenshots are 1672×941 (desktop) and 390×844 (mobile); use those export dimensions for visual comparison. The concept is the visual source of truth for composition and styling. Use docs/SWIFTALK-MVP-ROADMAP.md for feature boundaries and docs/superpowers/plans/2026-11-26-phase-4-realtime-messaging.md for existing frontend/API behavior. Mobile auth, the public landing, standalone `/account`, and public-user profile have no dedicated Stitch frame: style them from shared tokens and adjacent approved surfaces without claiming pixel-for-pixel reference parity.

## Global Constraints

- This is a frontend visual implementation checkpoint between roadmap Phases 4 and 5; do not add product features from later phases.
- **Do not use gradients anywhere in the interface.** All buttons, message bubbles, cards, panels, page backgrounds, overlays, and active states use solid colors. Do not use CSS linear-gradient(), radial-gradient(), or conic-gradient(), gradient images, or gradient-filled SVGs.
- Use the concept's restrained palette: primary #395777, secondary #526F91, canvas #F8F9FB, surface #FFFFFF, divider #DDE3EA, text #263445, readable muted text #5E6D80, and outgoing/selected surface #EAF0F6. Use Inter throughout. Give interactive control boundaries their own darker token so they can meet 3:1 without darkening decorative dividers.
- Match the desktop concept at 1672×941 (16:9) and the supplied mobile screens at 390×844. Smaller and intermediate widths must remain usable and must not introduce horizontal scrolling.
- Preserve current routes, API shapes, authentication/CSRF, Socket.IO events, message delivery/recovery, read receipts, account preferences, and logout behavior.
- Preserve the existing server-set HttpOnly session cookie and CSRF request flow, including keeping the CSRF token in module memory. Do not expose or store JWT/session tokens in browser storage, weaken CSRF/CORS protections, or move authorization decisions into UI-only checks.
- Preserve the existing light/dark preference and persistence. Reuse the existing theme control when presenting account settings in the desktop profile dialog and mobile profile screen; do not add a second theme feature, a theme control to the side menu, or new persistence behavior.
- Do not add backend endpoints, Prisma changes, API contracts, dependencies, or a frontend test framework.
- Do not implement Redis presence, typing indicators, Favorites, attachments, photo upload, or new notification behavior. These remain in their roadmap phases. Do not render inert clickable placeholders for deferred features; in particular, the Favorites row appears when roadmap Phase 6 implements it.
- The Stitch portraits are fictional design examples. Current PublicUser, CurrentUser, and ChatSummary.peer types have no photo URL. Do not map fictional photos onto live users, add static bundled portraits to authenticated accounts, or change the API in this checkpoint. Style the avatar area and keep the current initials fallback; real photo data and upload remain in roadmap Phase 7.
- The screenshots include features deliberately deferred by the product roadmap. Do not count these as visual defects in this checkpoint: the Favorites chat is deferred to roadmap Phase 6; working attachments, real profile photos, and avatar editing are deferred to roadmap Phase 7; real peer presence is deferred to roadmap Phase 5. Until then, omit nonfunctional controls, keep initials, and never infer user presence from the Socket.IO connection state.
- Show the email address only on the signed-in user's own profile surface, as in the approved own-profile screens. Never expose email on a public user profile; its `PublicUser` data remains limited to public fields.
- Keep message and profile values rendered as escaped React text. Do not use dangerouslySetInnerHTML.
- Preserve existing uncommitted work. At implementation start, record git status --short and inspect the diffs of files this plan will touch. Do not stage whole shared files or commit unless the user requests it.

## Review Focus

- **Theme and solid fills:** inspect both themes for readable contrast and run a source search for gradient functions and gradient image fills; no UI use is allowed.
- **Narrow and intermediate viewports:** verify navigation, chat list, thread, profile and auth screens at 320px, 390px, 767px, 768px, 1023px, 1024px, and 1672px; no clipped controls or horizontal overflow. At 320×568 and 390×844, ensure registration remains vertically scrollable and its confirmation, errors, submit, and login link remain reachable when the viewport or mobile keyboard reduces available height.
- **Missing photos and long names:** verify the current initials fallback, long usernames and message previews without layout expansion; do not invent a photo URL absent from the API.
- **Existing loading, empty, and error states:** verify each route keeps its current feedback and gives it the same spacing and contrast as the successful state.
- **Keyboard and screen reader operation:** verify visible focus, accessible names on icon-only controls, dialog focus containment, Escape/backdrop close, and focus restoration.

---

## File Map

- Modify frontend/app/layout.tsx: load Inter through next/font/google with Latin and Cyrillic subsets and expose its CSS variable at the root.
- Modify frontend/app/globals.css: shared light/dark tokens, typography, solid button states, surfaces, layout, and responsive rules; use the Inter variable from layout.tsx.
- Reuse and adjust frontend/components/icons.tsx: consistent line icons; do not create a second icon library.
- Restyle existing components as needed: frontend/components/auth-form.tsx, frontend/components/app-shell.tsx, frontend/components/chat-list.tsx, frontend/components/chat-view.tsx, frontend/components/profile-modal.tsx, frontend/components/account-settings-form.tsx, frontend/components/user-profile.tsx, and frontend/components/user-search.tsx.
- Inspect route wrappers only when a concrete layout hook is missing: frontend/app/page.tsx, frontend/app/login/page.tsx, frontend/app/register/page.tsx, frontend/app/chats/layout.tsx, frontend/app/chats/page.tsx, frontend/app/chats/[chatId]/page.tsx, frontend/app/account/page.tsx, and frontend/app/users/[username]/page.tsx.
- Do not modify backend files, Prisma schema/migrations, Docker configuration, or API/event contracts.

## Phases

### Phase 1: Shared design foundation

**Files:** frontend/app/layout.tsx, frontend/app/globals.css, frontend/components/icons.tsx.

**Interfaces:** Produces the Inter root font variable and semantic color, typography, spacing, radius, shadow, focus, and solid-control tokens shared by every screen; existing components continue to use their current APIs. Define typography tokens --text-heading: 20px, --text-body: 16px, --text-label: 14px, and --text-meta: 13px, with body line-height 1.5 and label/metadata line-height 1.4. Define and reuse these light color tokens in frontend/app/globals.css: --background #F8F9FB, --surface #FFFFFF, --foreground #263445, --muted #5E6D80, --border #DDE3EA for decorative dividers, --control-border #7A8798 for input/outlined-control boundaries, --accent #395777, --accent-foreground #FFFFFF, --accent-secondary #526F91, --selected #EAF0F6, --hover #F2F4F7, --message-own #EAF0F6, --message-peer #FFFFFF, and --focus-ring #395777. Preserve these dark tokens: --background #111827, --surface #1D2738, --foreground #EDF2FF, --muted #A8B2C5, --border #354156 for decorative dividers, --control-border #74829B, --accent #91A8FF, --accent-foreground #111827, --selected #263650, --hover #29364A, --focus-ring #91A8FF, --message-own #2A3B54, and --message-peer #1D2738. Define spacing tokens --space-1: 4px, --space-2: 8px, --space-3: 12px, --space-4: 16px, --space-6: 24px, and --space-8: 32px; --radius-control: 8px; --radius-surface: 12px; --radius-message: 12px; --shadow-elevated: 0 8px 24px rgba(38, 52, 69, 0.10). Buttons and icon-only hit areas are at least 44×44px. Use :focus-visible with a 2px solid focus ring and 2px offset. Keep decorative dividers low-contrast; use --control-border for interactive boundaries.

- [x] Record the starting worktree state and inspect current tokens, data-theme handling, icon component, and avatar markup.
- [x] Replace the old light palette with the exact concept colors listed in Global Constraints; keep a readable solid-color dark token set and existing theme behavior.
- [x] Replace Geist with Inter from next/font/google in frontend/app/layout.tsx; expose it as --font-inter with Latin and Cyrillic subsets on the root body. Update frontend/app/globals.css and its Tailwind font token to use --font-inter.
- [x] Establish shared type sizes from the concept: use the 20px heading token as the base and allow screen-specific headings up to 24px; body/message text 14–16px with 1.5 line-height, labels 14px with 1.4 line-height, and metadata 12–13px with 1.4 line-height. Use the defined control/message radii and spacing tokens.
- [x] Restyle button variants with solid fills only. Keep hover, active, disabled, and focus states as solid color/border changes; do not use gradients or image fills.
- [x] Reuse the existing Icon component and style the current initials avatar consistently in the rail, chat list, conversation header, profile dialog, and public profile. Do not add portrait assets or avatar URL fields in this checkpoint.
- [x] Run npm --prefix frontend run lint and npm --prefix frontend run build; both must exit 0.

**Acceptance:** Inter loads for Latin and Cyrillic; shared tokens replace per-page color literals; both themes compile; UI styles contain no gradients; initials remain readable wherever the API has no photo.

### Phase 2: Landing, sign-in, and registration

**Files:** frontend/app/globals.css, frontend/components/auth-form.tsx, frontend/components/user-search.tsx, and only if required, frontend/app/page.tsx, frontend/app/login/page.tsx, frontend/app/register/page.tsx.

**Interfaces:** Consumes Phase 1 tokens and existing auth/API contracts. Produces the existing public, login, and registration routes styled with the shared design tokens; form fields, validation, and route/API interfaces remain unchanged.

- [ ] Match the Stitch sign-in and registration screens' card hierarchy, spacing, typography, field borders, and solid primary button; keep the existing required email field and password confirmation behavior.
- [ ] Style the public landing/search screen with the same logo, typography, surfaces, and solid buttons without changing signed-in or signed-out destinations; there is no dedicated Stitch landing frame, so preserve its existing structure and use adjacent approved screens only as style references.
- [ ] Preserve field labels, autocomplete/input types, validation errors, submitting/disabled states, and role="alert" behavior.
- [ ] Adapt sign-in and registration for 320–767px widths from their desktop Stitch composition; Stitch has no mobile auth frame. Keep registration a single-column, auto-height form with 16px side gutters, normal page scrolling, and every current field/action visible and reachable. Preserve the current password-confirmation field even though it is absent from the mockup; do not hide fields or constrain the page to a fixed height.
- [ ] Verify auth flows at 1672×941; verify `/register` at 320×568 and 390×844, including vertical reachability of confirmation, errors, submit, and login link while the mobile keyboard is open or the viewport height is reduced. Check `/login` at 390×844, route transitions, and no horizontal overflow. Treat mobile as responsive behavior, not pixel comparison to a missing frame; use no gradients.

**Acceptance:** Existing auth flows and required fields work; desktop composition follows the Stitch screens; mobile auth has no horizontal overflow, and registration stays vertically scrollable with every field/action reachable at short viewport heights.

### Phase 3: Desktop messenger, chat list, and profile dialog

**Files:** frontend/app/globals.css, frontend/components/app-shell.tsx, frontend/components/chat-list.tsx, frontend/components/profile-modal.tsx, frontend/components/account-settings-form.tsx, frontend/components/user-search.tsx.

**Interfaces:** Consumes Phase 1 tokens and Phase 2 shared controls. Produces the desktop navigation rail, search/chat sidebar, selected chat row, active conversation frame, and profile dialog. Reuse the existing chat, user, theme, preference, and logout APIs without changing their types.

- [ ] Match the desktop chat concept at 1672×941: navigation rail, chat/search column, active conversation surface, header, selected row, separators, and spacing. Keep widths fluid where the concept does not specify a fixed width.
- [ ] Style chat rows with avatar/fallback, name, preview, timestamp, unread count, hover and selected states. Long text must truncate or wrap inside its own area.
- [ ] Match the own-profile dialog over the dimmed messenger background, including display name, @username, the current user's email, initials avatar, notification/theme controls, logout action, and close action. Show the email only in this authenticated self-profile surface. Expose existing preferences using the same API and ThemeProvider behavior; retain them on `/account` and do not add another persistence path.
- [ ] Refactor AccountSettingsForm to accept the exact props { initialUser?: CurrentUser; variant?: "page" | "profile" }. The page variant keeps name, theme, notifications, and logout; the profile variant reuses the same save/logout logic and displays theme, notifications, and logout without a duplicate API implementation. ProfileModal passes its current user as initialUser; when it is provided, initialize from it and skip the redundant /auth/me request. The /account route continues fetching and using the page variant.
- [ ] Omit the portrait-edit control until Phase 7; do not show a nonfunctional or inert photo-edit affordance.
- [ ] Preserve existing search, chat navigation, menu actions, settings links, and logout behavior. Do not render a dummy Favorites row or theme-in-menu control; add the Favorites row only with its Phase 6 feature.
- [ ] Preserve dialog semantics and keyboard behavior: initial focus, Tab/Shift+Tab containment, Escape/backdrop close, and focus restoration to the trigger.
- [ ] Verify authenticated/unauthenticated, empty/populated list, open/closed profile, and search states at desktop width. Record a test account's initial notification/theme values; change both preferences from the profile dialog and /account, reload to confirm persistence, restore the original values, verify logout, and check long names and initials fallback.

**Acceptance:** Desktop chat and profile surfaces follow the Stitch concept within the roadmap boundary; existing preference changes, logout, and routes still work; no live user is assigned a fictional portrait; all buttons use solid fills.

### Phase 4: Conversation, account, and user profile

**Files:** frontend/app/globals.css, frontend/components/chat-view.tsx, frontend/components/account-settings-form.tsx, frontend/components/user-profile.tsx; inspect the existing route wrappers only as needed.

**Interfaces:** Consumes shared tokens and icons from Phase 1. Produces styled conversation and account/user-profile content while retaining the existing ChatMessage, ChatSummary, CurrentUser, REST, and Socket.IO contracts.

- [ ] Match the conversation header and message area to the concept using distinct solid incoming/outgoing bubble surfaces, compact timestamps, and existing sent/read indicators.
- [ ] Restyle the composer, emoji text input, send button, and loading/empty/error states. Do not implement attachments; if an attachment control already exists but has no working behavior, hide it rather than presenting it as an active control.
- [ ] Match the standalone account and public-user identity blocks, initials avatar area, forms, notification preference, theme selector, save feedback, and logout to the concept's component style. Keep the current user's email on self-profile/account surfaces only; never show it on the public-user profile, which has no dedicated Stitch frame. Where settings repeat in the profile dialog, share existing form/state logic; do not imply real profile photos before Phase 7 supplies photo data.
- [ ] Keep peer presence placeholder separate from the Socket.IO connection state until roadmap Phase 5 supplies actual presence.
- [ ] Verify message send/recovery/read receipts, account save/theme persistence, profile-to-chat navigation, error states, and absent-avatar fallback without changing API/event contracts.

**Acceptance:** Existing conversation and account behavior remains intact; screen surfaces and controls share the approved palette and solid fills.

### Phase 5: Mobile adaptation

**Files:** frontend/app/globals.css; inspect or modify frontend/components/app-shell.tsx, frontend/components/chat-list.tsx, frontend/components/chat-view.tsx, frontend/components/auth-form.tsx, frontend/app/page.tsx, frontend/app/login/page.tsx, frontend/app/register/page.tsx, and frontend/app/account/page.tsx only where a concrete mobile layout hook is missing.

**Interfaces:** Consumes completed desktop/auth/profile styling from Phases 2–4. Produces single-pane mobile navigation at phone widths, matching the three provided mobile screens without new mobile-only features.

- [ ] Match the 390×844 Stitch chat-list screen: one-column layout, search, chat rows with initials avatars, and the existing navigation controls. The generated portraits remain concept-only until Phase 7 provides real photo URLs.
- [ ] Match the 390×844 chat-thread screen with a compact header, visible back navigation, message history, and composer. On a phone show either the list or the thread, not both squeezed together.
- [ ] Match the mobile profile/settings screen; show the current initials avatar until Phase 7 provides photo data, and keep settings reachable without adding archive, stories, or deferred Favorites.
- [ ] Reflow landing, sign-in, and registration screens using their existing controls and content. For `/register`, retain every field including password confirmation in a single-column, auto-height page that scrolls vertically when needed; no horizontal scrolling or clipped fields/actions.
- [ ] Use these responsive behaviors: at 1024px and wider keep the 64px navigation rail, 340px chat sidebar, and flexible conversation pane; at 768–1023px keep all three with a 56px rail and 280px sidebar; at 767px and narrower show one pane at a time, with a 56px top bar and a 64px bottom navigation on the chat list. The bottom navigation has exactly two links: Чаты to /chats and Настройки to /account; hide it in the open-chat and profile/settings views. The open-chat route shows the thread and back link; /account shows the full-screen profile/settings page with its back navigation.
- [ ] Add or adapt the /account back link to return to /chats on mobile, then check 320px, 390px, 767px, 768px, 1023px, 1024px, and 1672px widths for overflow, clipping, usable hit targets, readable message bubbles, and reachable back/menu/profile actions. Check registration at 320×568 and 390×844 heights; vertical scrolling must keep the confirmation field, validation feedback, submit button, and login link reachable when the keyboard reduces the viewport.

**Acceptance:** Mobile screens preserve desktop content and behavior, follow the provided mobile compositions, and work at narrow phone widths.

### Phase 6: Visual, accessibility, and behavior review

**Files:** Review all files listed in the File Map; modify only concrete defects owned by this plan.

**Interfaces:** Consumes completed Phases 1–5 and produces a reviewed frontend change with lint/build, browser, responsive, accessibility, contrast, and no-gradient checks recorded.

- [ ] Run npm --prefix frontend run lint and npm --prefix frontend run build; both must exit 0.
- [ ] Compare screenshots at 1672×941 and 390×844 with the exact Stitch screens listed in the Spec. Compare composition and styling while allowing only the explicitly deferred Favorites, attachment, photo/edit, and presence differences in Global Constraints. Mobile auth, the landing, standalone `/account`, and public-user profile have no dedicated frames; check those against shared tokens and adjacent approved screens. Also inspect 320px, 768px, and 1023px widths for responsive transitions. Store temporary captures outside the repository.
- [ ] Exercise keyboard navigation, focus visibility, accessible icon names/roles/states, modal focus containment/dismissal/restoration, text and control contrast, disabled controls, and both saved themes. Change the test account's stored theme, reload to verify persistence, and restore its starting value.
- [ ] Exercise a 32-character username, 80-character display name, 4,000-character message, and long preview. Verify that absent photo data renders the initials fallback and ensure text never widens the page.
- [ ] Confirm the signed-in user's email appears only on own-profile/account surfaces and is absent from public-user profiles.
- [ ] Search changed UI source with rg -n -i -e linear-gradient -e radial-gradient -e conic-gradient frontend and inspect SVG/image fills and background-image declarations; expected result: no gradient use.
- [ ] If the Docker stack is stopped, start it with docker compose up -d --build postgres redis backend frontend. Run the local two-user chat smoke flow with fabricated accounts/messages; do not reset or remove volumes. Confirm realtime delivery and receipts remain unchanged.
- [ ] Review the final diff against the starting worktree state. Confirm no backend/API changes, no deferred feature additions, no unrelated staging, and no generated screenshots left in the repository.

**Acceptance:** Lint/build pass; screens match the approved concept within the roadmap's deferred-feature boundaries; no gradients appear anywhere; behavior, accessibility, responsive layout, and existing themes are verified. Live account avatars remain initials until Phase 7 adds photo data.

## Dependencies and Recovery

Phases run in order: each consumes the shared tokens from Phase 1, while mobile adaptation depends on the finished desktop/auth/profile layouts. Treat this as the UI phase roadmap; before coding a phase, create and review a phase-specific implementation plan in docs/superpowers/plans/. After each phase, report its changed files and checks, then wait for the user's review before starting the next phase. If a phase fails its checks, fix that phase before proceeding. If a visual change breaks a current route or message/account behavior, revert only the plan-owned UI change and preserve the starting worktree changes. Do not reset the repository, delete user data, or revert unrelated files.
