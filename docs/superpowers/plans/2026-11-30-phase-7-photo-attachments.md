# Phase 7 Chat Photos and Profile Avatars Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Let chat participants send and view JPEG, PNG, and WebP images up to 10,000,000 bytes, and let users upload, replace, and remove their profile avatar from the profile modal. Store bytes in a local Docker volume; restrict chat attachments to chat participants and make avatars visible wherever the existing public user profile is visible.

**Architecture:** Store image bytes on the backend filesystem and message-attachment metadata in PostgreSQL, linked to a normal persisted message. Store nullable avatar metadata on `User` and reuse the same validated storage service and Docker volume. Use authenticated, CSRF-protected uploads; authorize attachment reads by chat membership and avatar writes by account ownership. Avatar reads follow existing public-profile visibility and expose only image bytes, not storage metadata. Never expose the storage directory as a static public directory.

**Tech Stack:** NestJS 11, TypeScript, Multer 2.5.0 through `@nestjs/platform-express`, Prisma 7, PostgreSQL 16, Socket.IO 4.8.3, Next.js 16 App Router, React 19, Jest, Supertest, Docker Compose.

**Spec:** `docs/SWIFTALK-MVP-ROADMAP.md`, sections “Target MVP”, “Фаза 7. Фотографии и аватар профиля”, “Правила завершения каждой фазы”, and “Фаза 9. Тестирование и стабилизация”. Depends on completed phases 3–6 and their accepted message, authorization, realtime, and test-runner contracts.

## Global Constraints

- Complete phases 3–6 first. At implementation start inspect their actual code and diffs; reconcile the planned paths and message types to the completed implementation without recreating or overwriting prior work.
- Keep phase 7 to one image per message and one current avatar per user, JPEG/PNG/WebP, a maximum size of exactly `10_000_000` bytes, 8 megapixels, and 8192 pixels per side, and local storage. Decode and re-encode accepted images before storage so malformed data and excess dimensions are rejected and source metadata is removed. Do not add arbitrary file types, image albums, captions, cloud storage, or public deployment.
- Treat browser filename, extension, multipart MIME, and client-supplied chat ID as untrusted. Determine accepted type from file signature and decoder; accept only JPEG, PNG, and WebP. Derive stored extension and response MIME from the detected type.
- Generate storage keys with a cryptographically random UUID and canonical detected extension. Never use the supplied filename in a path, response, or log. Keep storage keys and filesystem paths out of API responses, message events, errors, and logs; translate filesystem failures to the common safe error shape.
- Authenticate uploads with the existing HttpOnly-cookie JWT and CSRF protections. Check chat membership before Multer writes the temporary upload; recheck membership in the message service. Check membership again for every image read.
- Enforce the byte and multipart limits in Multer on the server, then enforce decoded pixel and side-length limits in the image decoder; a frontend `accept` attribute and size check are usability aids only. Return the project's common API error shape for missing, unsupported, oversized, and unauthorized uploads.
- Keep the storage directory outside the frontend and serve no static directory. The image endpoint returns only bytes with an allowlisted JPEG/PNG/WebP signature, with detected `Content-Type`, `X-Content-Type-Options: nosniff`, and `Cache-Control: private, no-store`.
- Do not store image bytes in PostgreSQL. Commit message and attachment metadata in one Prisma transaction; if file movement or that transaction fails, remove temporary/final files created by that request. Never delete pre-existing user files during request cleanup.
- Preserve the existing text-only `CreateMessageDto` limits and successful response fields. Photo-only messages store `content: ''`; add `attachment: AttachmentSummary | null` to history, upload response, and `new_message` payloads, with `null` for text-only messages. Never expose internal `storageKey`.
- Avatar uploads use a separate owner-scoped profile endpoint and never create a chat message. Store only a nullable generated storage key, detected MIME, and byte size on the owning user; expose `avatarUrl: string | null` in public user and peer chat summaries. Never expose storage keys, paths, original filenames, or unnecessary upload metadata. Replacing/removing an avatar may delete only the prior avatar file owned by that user after metadata changes succeed; on failure, retain the prior avatar and file.
- Keep request compensation (`removeRequestFiles`) limited to files created by that upload request. Add a separate validated `removeStoredImage(storageKey)` operation for avatar-owner actions; call it only with the prior key read from that same user's persisted avatar record, and only after the database update/clear succeeds. It must validate the generated-key format and resolve under `UPLOAD_STORAGE_DIR`.
- Avatar reads match existing public-profile visibility: anyone who can already view a public user profile may load that user's avatar bytes. Upload and removal require the authenticated owner plus CSRF protection. Return validated MIME with `nosniff`; do not make chat attachment reads public.
- Reuse phase 6 chat/message notification behavior: image-only chat-list and in-app notification previews show the fixed text “Фото”; send realtime message and notification events only after persistence, and exclude the sender from notification recipients.
- Run the demo locally on one computer through Docker Compose. PostgreSQL, Redis, and image files stay internal to Docker; the application remains bound to localhost. Do not reset existing database or Docker volumes.
- Use a dedicated `swiftalk_phase7_test` PostgreSQL database and Redis logical DB 3 for E2E. Point test uploads at an isolated temporary directory in the test container, never at the demo's `uploads_data` volume. Clean only files and rows created by each test; never drop/reset databases or volumes.
- Phase 7 adds no additional backend instance, Redis Adapter, or distributed file-storage mechanism; those remain outside this phase. Photo support does not block the already working MVP Core/Extended demo.
- Preserve unrelated worktree changes and stage only phase 7-owned hunks after reviewing staged diffs.

## Review Focus

- A non-participant uploads or requests an image by a guessed attachment ID: reject upload before staging and make attachment reads indistinguishable from a missing image; cover the membership guard and authenticated-read tests in Tasks 2 and 4.
- A user sends HTML/SVG, malformed image bytes, or a file with a forged MIME/extension: reject it and never derive MIME or storage path from client metadata; cover valid decoding, malformed data, and filename cases in Tasks 1–2 and E2E in Task 4.
- An image exceeds 8 megapixels or 8192 pixels on either side: return 413 without leaving a file or message; cover dimensions in Task 2.
- A request exceeds `10_000_000` bytes: return 413 without leaving a file or message; cover the byte cap in Tasks 2 and 4.
- Database persistence fails after a validated file was staged or moved: leave no message, attachment row, or request-owned file; cover compensation in Task 2 service tests.
- The database retains attachment metadata but the file is missing or the demo container restarts: history remains readable, a missing image returns a safe not-found response, and files in the named volume remain available after restart; cover the missing-file case in Tasks 3–4 and the restart flow in Task 5.

---

## Prerequisites

- Phase 3 supplies authenticated chat history, `MessagesService`, `GET /messages/chat/:chatId`, and the `ChatMessage` shape.
- Phase 4 supplies HttpOnly-cookie Socket.IO authentication, the `new_message` event, sender acknowledgement/deduplication, and the single-instance realtime delivery path.
- Phase 5 supplies the `/chats` shared socket and internal-only E2E Compose runner. Phase 6 supplies `ChatSummary`, Favorites, and in-app notification behavior.
- The current `Messages.content` is a required string, and the existing text DTO requires 1–4000 characters. Keep that text endpoint unchanged; the new image path creates an empty-content message only through its dedicated service method.
- The backend compiles as CommonJS and runs as the `node` user in Docker. Declare `multer@2.5.0` directly because the upload exception filter uses its error type; add `@types/multer@2.3.0` as a backend dev dependency for `Express.Multer.File`. Do not switch the project to ESM or add an image-processing dependency in this phase.
- The frontend has no test runner. Cover frontend interactions in the local browser flow and backend contracts with unit/E2E tests; do not introduce a frontend test framework.

## Contracts

- Upload: `POST /messages/chat/:chatId/image`, authenticated cookie plus CSRF token, multipart field `file`; response is the persisted `ChatMessage` with an added `attachment` object.
- Download: `GET /messages/attachments/:attachmentId`, authenticated cookie; only a participant in the associated chat receives the bytes. The URL contains only the numeric attachment ID.
- Avatar upload: `POST /users/me/avatar`, authenticated cookie plus CSRF token, multipart field `file`; replaces only the current user's avatar and returns the updated safe profile projection.
- Avatar removal: `DELETE /users/me/avatar`, authenticated cookie plus CSRF token; clears only the current user's avatar and is idempotent when no avatar exists.
- Avatar read: `GET /users/:username/avatar`; serves only validated image bytes when the corresponding public profile is viewable. It never serves a chat attachment or reveals its storage key.
- `AttachmentSummary = { id: number; mimeType: 'image/jpeg' | 'image/png' | 'image/webp'; sizeBytes: number }`. `ChatMessage.attachment` is this value or `null`. `storageKey`, original filename, and disk path are server-only.
- A photo-only `ChatMessage` has `content: ''`, one attachment, and the usual message ID, chat ID, sender ID, and timestamp. Existing text messages retain their content and receive `attachment: null` in API/history/event projections.
- `PublicUser.avatarUrl` and direct `ChatSummary.peer.avatarUrl` are nullable same-origin URLs; existing accounts remain `null`. Profile/search/chat projections do not include storage keys, disk paths, original names, or unnecessary avatar metadata.
- The existing `new_message` event carries this additive safe message shape. The existing phase 6 `message_notification` event uses preview “Фото” for photo-only messages.
- Upload failure contracts: missing file or malformed/unexpected multipart field -> 400; invalid/unsupported bytes -> 415; file larger than `10_000_000` bytes -> 413; non-participant -> the existing 403 contract. No failure response contains a local path or original filename.
- Avatar failures use the same size/type/error limits. Only the authenticated owner can upload or remove an avatar; a failed replacement retains the previous avatar. If profile visibility prevents reading a user, avatar reads follow the same not-found/authorization result rather than revealing account existence.

## File Map

- `messenger-backend/prisma/schema.prisma`, new `messenger-backend/prisma/migrations/20261130130000_phase7_image_attachments/migration.sql`: one optional `MessageAttachment` per `Messages` row, with unique `messageId`, generated `storageKey`, detected `mimeType`, and `sizeBytes`; cascade metadata deletion with message deletion.
- New additive migration `messenger-backend/prisma/migrations/20261130140000_phase7_profile_avatars/migration.sql`: nullable avatar storage key, detected MIME, and byte size on `User`; existing accounts remain without avatars.
- New `messenger-backend/src/attachments/attachment-storage.service.ts`, `src/attachments/attachment-storage.service.spec.ts`: signature and decoder validation, bounded image dimensions, metadata-stripping normalization, generated safe keys, staging/final file operations, and request-owned cleanup.
- `messenger-backend/src/messages/messages.controller.ts`, `src/messages/messages.service.ts`, `src/messages/messages.service.spec.ts`, `src/chat/chat.service.ts`, `src/chat/chat.service.spec.ts`: guarded multipart upload, photo message transaction, membership-protected binary response, attachment projection in history, and photo chat-list previews.
- `messenger-backend/src/user/user.controller.ts`, `src/user/user.service.ts`, their specs and DTOs: owner-only avatar upload/removal, public-profile-scoped avatar read, safe `avatarUrl` projection, and failure-safe replacement.
- New `messenger-backend/src/messages/guards/chat-participant.guard.ts` and `src/messages/multer-exception.filter.ts`: reject upload before the file interceptor writes bytes and map Multer size errors into the common 413 response.
- `messenger-backend/src/realtime/realtime.service.ts`, `src/realtime/realtime.service.spec.ts`: broadcast safe image-message data and the fixed photo notification preview after commit.
- `frontend/lib/api.ts`, `frontend/lib/types.ts`: multipart upload and image-fetch helpers plus `AttachmentSummary`/`ChatMessage` and nullable `avatarUrl` types.
- `frontend/components/chat-view.tsx`, `frontend/components/chat-list.tsx`, `frontend/components/profile-modal.tsx`, `frontend/app/globals.css`: chat-photo selection/rendering and profile-avatar upload, replacement, removal, fallback, and display in chat/profile surfaces.
- `messenger-backend/Dockerfile`, `docker-compose.yml`, `.env.example`, `messenger-backend/.env.example`, `messenger-backend/.gitignore`, `messenger-backend/package.json`, `messenger-backend/package-lock.json`: writable backend storage directory, named `uploads_data` volume, configured storage path, direct `multer@2.5.0` and `@types/multer@2.3.0` dependencies, and exclusion of local upload files from Git.
- `docker-compose.phase4-test.yml`, new `messenger-backend/test/phase7-attachments.e2e-spec.ts`: isolated phase 7 database/Redis and E2E upload/access/size/cleanup coverage.
- `README.md`, `frontend/README.md`, `messenger-backend/README.md`, and the Phase 9 transfer note in `docs/SWIFTALK-MVP-ROADMAP.md`: local photo behavior, limits, authenticated access, volume persistence, and the requirement to transfer the media volume alongside a future PostgreSQL dump.

## Tasks

### Task 1: Add attachment metadata and safe local storage

**Files:**
- Modify: `messenger-backend/prisma/schema.prisma`
- Create: `messenger-backend/prisma/migrations/20261130130000_phase7_image_attachments/migration.sql`
- Create: `messenger-backend/prisma/migrations/20261130140000_phase7_profile_avatars/migration.sql`
- Create/test: `messenger-backend/src/attachments/attachment-storage.service.ts`, `src/attachments/attachment-storage.service.spec.ts`
- Modify: `messenger-backend/src/messages/messages.module.ts`
- Modify: `messenger-backend/src/user/user.module.ts`, `src/user/user.service.ts`, `src/user/users.controller.ts`
- Modify: `messenger-backend/package.json`, `messenger-backend/package-lock.json` (Multer and Sharp)

**Interfaces:**
- Produces: `AllowedImageMime = 'image/jpeg' | 'image/png' | 'image/webp'`; `ValidatedImageUpload = { temporaryPath: string; sizeBytes: number; mimeType: AllowedImageMime; extension: 'jpg' | 'png' | 'webp' }`; `validate(file: Express.Multer.File): Promise<ValidatedImageUpload>`, `store(upload: ValidatedImageUpload): Promise<string>` returning a generated storage key, `openReadStream(storageKey: string): Promise<import('node:fs').ReadStream>`, `removeRequestFiles(temporaryPath: string, storageKey?: string): Promise<void>` for request compensation, and `removeStoredImage(storageKey: string): Promise<void>` for explicitly owner-authorized avatar replacement/removal after metadata changes.
- `Messages.attachment` is optional one-to-one. `MessageAttachment` has `id`, unique `messageId`, unique generated `storageKey`, MIME string constrained in service to the three allowed values, and `sizeBytes`.
- `User` receives nullable `avatarStorageKey`, `avatarMimeType`, and `avatarSizeBytes`; add no required/default value or backfill. Keep attachment and avatar metadata distinct while reusing common file validation/storage operations.

- [x] **Step 1: Declare the upload dependencies** from `messenger-backend`: run `npm install multer@2.5.0`, then `npm install --save-dev @types/multer@2.3.0` and `npm install sharp`; expect Multer and Sharp to have direct, locked dependencies.
- [x] **Step 2: Add storage service unit tests** for decoded and normalized JPEG/PNG/WebP, stripped source EXIF metadata, malformed/unsupported data, excessive pixel/side dimensions with staged-file cleanup, canonical UUID keys independent of the client filename, no-overwrite behavior, path-escape rejection, safe filesystem errors that omit paths/keys, startup cleanup limited to `.tmp`, request cleanup limited to request-owned files, and `removeStoredImage` limited to one validated persisted key.
- [x] **Step 3: Run the focused storage tests** with `cd messenger-backend; npm test -- --runInBand attachment-storage.service.spec.ts`; expect the new service cases to fail before implementation.
- [x] **Step 4: Add the `MessageAttachment` Prisma relation and additive migration.** Set `Messages.attachment` to an optional one-to-one relation; make `messageId` unique and set the required attachment-to-message relation to `onDelete: Cascade` in Prisma and `ON DELETE CASCADE` in SQL. Add no binary column, backfill, or change to existing message rows.
- [x] **Step 5: Add nullable avatar metadata and a separate additive migration.** Add `avatarStorageKey`, `avatarMimeType`, and `avatarSizeBytes` to `User`, all nullable, with no backfill/default and no avatar bytes in PostgreSQL. Keep generated avatar keys unique among stored image records or otherwise ensure the storage service cannot overwrite an existing file.
- [x] **Step 6: Implement `AttachmentStorageService.validate(file)`** with an input-byte cap and bounded read of the staged file. Accept JPEG signature `FF D8 FF`, the full eight-byte PNG signature, and RIFF/WEBP markers; verify the decoder format, ignore supplied filename/extension/MIME, reject malformed data, images above 8 megapixels or 8192 pixels per side, and normalized output above `10_000_000` bytes. Re-encode in the detected format with orientation applied and source metadata removed. Return the exact `ValidatedImageUpload` shape above, with `sizeBytes` describing stored bytes. On validation failure, remove only `file.path` (the request's server-generated staging path).
- [x] **Step 7: Implement `AttachmentStorageService.store(upload)` and cleanup**. Generate a `crypto.randomUUID()` key with canonical extension, move only the validated staged file under the storage root without overwriting an existing key, and return the key. Resolve paths under the configured root and reject malformed keys. If moving fails, remove only a partial file created by that attempt. `removeRequestFiles` deletes only this request's supplied staging/final files; `removeStoredImage` validates and deletes exactly one persisted key supplied by the owner-authorized avatar service after a successful metadata change.
- [x] **Step 8: Implement safe image reads** by validating generated storage keys, resolving only under the configured root, and opening only that file; resolve after the stream `open` event. Map `ENOENT` safely without exposing paths. Parse attachment IDs at the controller boundary.
- [x] **Step 9: Configure storage** with absolute `UPLOAD_STORAGE_DIR` (default `/app/uploads`), restrictive root and private `.tmp` permissions, random temporary names, server upload cap `10_000_000`, and startup cleanup limited to stale `.tmp` files.
- [x] **Step 10: Validate both additive Prisma migrations** with `cd messenger-backend; npx prisma validate`; expected: optional message attachment and nullable avatar metadata are valid and existing rows/data remain unchanged.
- [x] **Step 11: Rerun storage unit tests** with `cd messenger-backend; npm test -- --runInBand attachment-storage.service.spec.ts`; expect accepted signatures map to canonical MIME/extensions, invalid types are rejected, and cleanup cannot escape the storage root or delete unrelated files.

### Task 2: Upload and persist an authorized photo message

**Files:**
- Modify/test: `messenger-backend/src/messages/messages.controller.ts`, `src/messages/messages.service.ts`, `src/messages/messages.service.spec.ts`
- Create/test: `messenger-backend/src/messages/guards/chat-participant.guard.ts`, `src/messages/multer-exception.filter.ts`
- Modify/test: `messenger-backend/src/realtime/realtime.service.ts`, `src/realtime/realtime.service.spec.ts`

**Interfaces:**
- Produces: `MessagesService.createImageMessage(userId: number, chatId: number, file: Express.Multer.File): Promise<ChatMessage>`.
- Produces: `POST /messages/chat/:chatId/image` with field name `file`; server limits `files: 1`, `fields: 0`, `parts: 1`, `fileSize: 10_000_000`.
- Produces `ChatMessage.attachment: AttachmentSummary | null`; photo-only message has empty `content`, detected MIME, byte size, and normal persisted IDs/timestamp.

- [x] **Step 1: Add message-service tests** named `creates_image_message_for_chat_member`, `rejects_image_upload_for_non_member`, `stores_empty_content_for_photo_only_message`, `updates_chat_last_message_and_sender_read_marker`, `rolls_back_metadata_and_file_on_transaction_failure`, `does_not_notify_favorites_sender`, `does_not_fail_upload_when_notification_emit_fails`, and `emits_image_message_after_commit`. Assert notifications target other participants only, the preview is “Фото”, and storage paths never appear in the event.
- [x] **Step 2: Run the focused message tests** with `cd messenger-backend; npm test -- --runInBand messages.service.spec.ts`; expect new image cases to fail before implementation.
- [x] **Step 3: Add `ChatParticipantGuard`** for the upload route. Parse positive `chatId` from the URL and check authenticated `request.user.userId` before `FileInterceptor` runs; return the existing 403 contract for non-members and do not write a temp file.
- [x] **Step 4: Configure the upload endpoint** with a private disk-backed Multer staging path, `FileInterceptor('file')`, and the exact limits in the interface. Map Multer `LIMIT_FILE_SIZE` to 413 and other malformed/unexpected multipart errors to 400 using the common API error shape; return 400 if the file field is absent and 415 for unsupported signatures. Confirm Multer removes any partial staged file when it aborts an oversized request.
- [x] **Step 5: Implement `MessagesService.createImageMessage(userId, chatId, file)`** to recheck membership, validate and store the file, then create the message plus attachment metadata in one Prisma transaction. Apply the same monotonic sender read-marker and `chat.lastMessageAt` updates as text messages. If validation, file movement, or the transaction fails, remove only this request's temporary/final file; do not persist a message on failure.
- [x] **Step 6: Return and broadcast the safe message projection** only after commit. Include attachment ID/MIME/size but omit `storageKey` and the original filename; emit `new_message` using the established realtime service and send the phase 6 “Фото” notification as best-effort so a notification error cannot fail the persisted upload response. Keep text `CreateMessageDto` and its endpoint unchanged.
- [x] **Step 7: Rerun focused tests and build** with `cd messenger-backend; npm test -- --runInBand messages.service.spec.ts realtime.service.spec.ts` and `cd messenger-backend; npm run build`; expected: members receive one persisted photo message, non-members receive none, and failed writes leave no row or file.

### Task 3: Authorize image reads and include attachments in history

**Files:**
- Modify/test: `messenger-backend/src/messages/messages.controller.ts`, `src/messages/messages.service.ts`, `src/messages/messages.service.spec.ts`
- Modify/test: `messenger-backend/src/chat/chat.service.ts`, `src/chat/chat.service.spec.ts`
- Modify: `frontend/lib/types.ts`

**Interfaces:**
- Produces: `GET /messages/attachments/:attachmentId`, authenticated with the existing cookie; checks membership against the attachment's message/chat before opening the file.
- Produces: history/event attachment summary `{ id, mimeType, sizeBytes }`; never returns storage keys, absolute paths, or the upload filename.

- [x] **Step 1: Add image-read and projection tests** named `streams_image_to_chat_member`, `denies_image_to_non_member`, `does_not_expose_storage_key_in_history`, `returns_not_found_for_missing_file`, and `keeps_history_available_when_image_file_is_missing`.
- [x] **Step 2: Run the focused read tests** with `cd messenger-backend; npm test -- --runInBand messages.service.spec.ts`; expect the new route and projection cases to fail before implementation.
- [x] **Step 3: Extend chat history queries and `ChatMessage` types** to include `attachment: AttachmentSummary | null` for old and new messages. Update the chat-list latest-message projection to use “Фото” when content is empty and a photo attachment exists; preserve existing text previews and pagination ordering.
- [x] **Step 4: Implement the protected image-read route**. Load attachment metadata by numeric ID, check current user membership in the associated chat before touching storage, reject any stored MIME outside `AllowedImageMime`, call `AttachmentStorageService.openReadStream(storageKey)`, and return the bytes with the allowlisted MIME, `nosniff`, `private, no-store`, and inline disposition headers.
- [x] **Step 5: Handle missing storage bytes safely** by returning the common 404 response without leaking the key/path; do not delete the database row or make history loading fail.
- [x] **Step 6: Verify backend history/read behavior** with `cd messenger-backend; npm test -- --runInBand messages.service.spec.ts chat.service.spec.ts`; expected: members can load metadata and bytes, outsiders get no bytes, and text-only summaries remain unchanged except for `attachment: null`.
- [x] **Step 7: Add avatar service/controller tests** named `uploads_avatar_for_authenticated_owner`, `rejects_avatar_upload_without_csrf`, `rejects_avatar_change_for_another_user`, `reads_avatar_under_public_profile_visibility`, `replaces_only_owners_previous_avatar`, `removes_only_owners_avatar`, `keeps_previous_avatar_when_database_update_fails`, and `does_not_expose_avatar_storage_metadata`. Assert attachment routes remain member-only.
- [x] **Step 8: Implement owner-controlled avatar upload/removal** at `POST /users/me/avatar` and `DELETE /users/me/avatar`, using the shared image validator/storage service and the same file limits. Persist only the current user's generated key/MIME/size. On replacement, write and validate the new image first, commit metadata, then remove the old file; if validation or metadata update fails, clean only the new request-owned file and leave old metadata/file intact. Removal clears metadata before deleting the old file and is idempotent.
- [x] **Step 9: Add an authenticated-profile-scoped avatar read** at `GET /users/:username/avatar`. Require the same JWT authentication as the existing profile endpoint before reading bytes; return allowlisted MIME, `X-Content-Type-Options: nosniff`, and `Cache-Control: private, no-store`. Add nullable `avatarUrl` to safe `PublicUser` and direct peer summaries; return `null` when absent. Never expose storage keys or local paths.
- [x] **Step 10: Verify avatar API and storage behavior** with focused user-service/controller tests plus Prisma validation/build; expected: only the owner changes the avatar, public profile access rules are preserved, old files are removed only after successful replacement, and chat attachment authorization remains unchanged.

### Task 4: Add isolated attachment E2E coverage and Docker persistence

**Files:**
- Create: `messenger-backend/test/phase7-attachments.e2e-spec.ts`, guarded by `PHASE7_TEST_DATABASE_URL`
- Create: `docker-compose.phase7-test.yml`; modify `docker-compose.yml` and `messenger-backend/Dockerfile`
- Modify: `messenger-backend/.env.example`, root `.env.example`, `messenger-backend/.gitignore`

**Interfaces:**
- E2E uses `swiftalk_phase7_test`, Redis DB 3, and a test-only `UPLOAD_STORAGE_DIR` under the backend-test container's temporary filesystem. It never mounts or writes the demo `uploads_data` volume.
- Demo backend stores files at `/app/uploads`, mounted from named volume `uploads_data`; only the backend container mounts it.

- [x] **Step 1: Add guarded E2E cases** for both feature areas: attachment upload/read/member authorization/CSRF/signature/size-boundary/missing-file behavior; and avatar owner-only upload/removal, CSRF rejection, authenticated-profile-scoped read, replacement/clear, absent-avatar projection, and no storage metadata disclosure. Require database name `swiftalk_phase7_test` and Redis URL path `/3` before importing `AppModule`; use synthetic accounts and separate cookie agents. Clean only test-owned files and rows in dependency order. Do not flush Redis; these HTTP-only cases create no realtime presence keys. Assert rejected operations leave no staging file and errors omit filenames and paths.
- [x] **Step 2: Add the Compose test environment** with `PHASE7_TEST_DATABASE_URL` and `DATABASE_URL` pointing to `swiftalk_phase7_test`, `REDIS_URL=redis://redis:6379/3`, `UPLOAD_STORAGE_DIR=/tmp/swiftalk-phase7-uploads`, and the existing phase 4 test-only JWT/CSRF secrets. Publish no ports and do not mount `uploads_data` into `backend-test`.
- [x] **Step 3: Configure persistent demo storage** by creating `/app/uploads` in the runtime image, ensuring it is writable by the existing `node` user, adding the Compose named volume `uploads_data:/app/uploads` to `backend`, and declaring the named volume. Keep the backend port localhost-bound and do not mount storage into `frontend`.
- [x] **Step 4: Configure local paths and Git exclusion**: set `UPLOAD_STORAGE_DIR=/app/uploads` in Compose and the Docker environment example; set `UPLOAD_STORAGE_DIR=./uploads` in the backend local-development example and ignore `/uploads/` in `messenger-backend/.gitignore`.
- [x] **Step 5: Prepare only the phase 7 test database**: start the internal Postgres/Redis services, create `swiftalk_phase7_test` only if absent, then run `npx prisma migrate deploy` through `backend-test`. Verify the runner targets only that database and isolated test storage; do not drop/reset volumes.
- [x] **Step 6: Run the phase 7 E2E suite** with `docker compose -p swiftalk-phase7 --env-file .env.phase4-test -f docker-compose.phase7-test.yml --profile phase7-test run --build --rm backend-test`; expected: valid chat images and avatars pass, size/type limits are enforced, access rules hold, and rejected/failed requests leave no test-owned residue.
- [x] **Step 7: Validate both Compose configurations** with `docker compose config` and `docker compose -p swiftalk-phase7 --env-file .env.phase4-test -f docker-compose.phase7-test.yml --profile phase7-test config`; confirm only the demo backend mounts `uploads_data`, test services publish no ports, and the E2E target retains Jest and `socket.io-client`.

### Task 5: Send and display photos in the chat UI

**Files:**
- Modify: `frontend/lib/api.ts`, `frontend/lib/types.ts`
- Modify: `frontend/components/chat-view.tsx`, `frontend/components/chat-list.tsx`, `frontend/components/profile-modal.tsx`, `frontend/app/globals.css`

**Interfaces:**
- Produces: `uploadChatImage(chatId: number, file: File): Promise<ChatMessage>` using multipart `file`, credentials, and CSRF token without manually setting the multipart `Content-Type` header.
- Produces: `fetchChatImage(attachmentId: number): Promise<Blob>` using authenticated fetch and the existing common API-error parsing.
- Produces: profile-avatar upload/remove helpers and avatar rendering through the safe same-origin `avatarUrl`; an account with no image uses the existing initials/avatar fallback.

- [x] **Step 1: Add attachment API helpers and types**. For `FormData`, remove/omit any `Content-Type` header in `apiFetch` so the browser supplies its multipart boundary; keep the JSON default for other request bodies. Add `uploadChatImage` and `fetchChatImage` with `credentials: 'include'` and CSRF protection on upload.
- [x] **Step 2: Add image selection and upload UI** with an `<input type="file">` restricted for convenience to JPEG/PNG/WebP. Reject files above `10_000_000` bytes in the client with a readable error, keep the selection on failure, and clear it only after a successful upload.
- [x] **Step 3: Render persisted photo messages** using authenticated blob fetches and `URL.createObjectURL`; revoke blob URLs on replacement/unmount. Keep images bounded to the chat width, provide the alt text “Изображение в сообщении”, show loading/error states, and render `content` only when it is non-empty.
- [x] **Step 4: Merge upload response and `new_message` by persisted message ID** so the sender sees one photo message, while other active chat participants see the same image through the established event and authorized fetch route.
- [x] **Step 5: Show “Фото” in chat-list previews and in-app notification toasts** for image-only messages without exposing the original filename or filesystem key.
- [x] **Step 6: Add profile-avatar controls to the mockup-based profile modal.** Offer set/replace and remove actions, retain a clear fallback when no avatar exists, show upload progress/errors, and update the shell/chat-list peer avatar after success. Do not allow editing another user's avatar; disable duplicate submissions while a request is pending.
- [x] **Step 7: Run frontend checks** with `cd frontend; npm run lint` and `cd frontend; npm run build`; expected: multipart helpers pass lint/type checking and chat/photo/profile surfaces compile.

### Task 6: Document and verify the local photo flow

**Files:**
- Update: `README.md`, `frontend/README.md`, `messenger-backend/README.md`, `docs/SWIFTALK-MVP-ROADMAP.md`
- Manual verification: two authenticated browser profiles on the local Compose stack

**Interfaces:**
- Documentation describes allowed formats, byte and decoded-dimension limits, image normalization, attachment membership checks, owner-only avatar writes, public-profile-scoped avatar reads, the `uploads_data` volume, and that a future demo transfer must include this volume alongside the PostgreSQL dump.
- Produces: tested evidence that a participant can send/reload/view a photo and an outsider cannot fetch its bytes, and that owners can manage avatars visible according to profile visibility.

- [x] **Step 1: Run backend unit/build/lint checks** with `cd messenger-backend; npm test -- --runInBand attachment-storage.service.spec.ts messages.service.spec.ts realtime.service.spec.ts chat.service.spec.ts`; `cd messenger-backend; npm run build`; and `cd messenger-backend; npm exec -- eslint "src/**/*.ts" "test/**/*.ts"`. Omit `--fix` because the existing backend lint script auto-edits files.
- [x] **Step 2: Start the local demo** with `docker compose up -d --build postgres redis backend frontend`; confirm migrations apply and no existing database or volume is reset.
- [x] **Step 3: Run the two-profile browser flow** with fictional accounts: upload/replace/remove an avatar from the own-profile modal and verify it updates in the shell and peer chat list according to public-profile visibility. Send one JPEG, PNG, and WebP as separate photo-only messages; verify the recipient sees each over realtime; send an image into a different chat while the recipient is viewing another conversation and verify the in-app notification preview says “Фото”. Verify chat images render after navigation and backend restart. Send a text message and confirm it remains unchanged; confirm an outsider gets no chat-attachment bytes, another user cannot edit the avatar, and forged MIME/extension or oversized uploads show readable errors.
- [x] **Step 4: Update the Phase 9 roadmap transfer note** to state that restoring chat image or avatar metadata also requires transferring the matching `uploads_data` volume; do not add a transfer/backup implementation in phase 7.
- [x] **Step 5: Review the phase 7 diff** against the plan and pre-phase worktree state. Confirm only the attachment and nullable avatar migrations are added, chat downloads check membership, avatar writes check ownership, no storage path/original filename is exposed, no static upload serving exists, and no phase 8 scaling code was introduced.
- [ ] **Step 6: Commit only phase 7-owned changes** after inspecting staged diffs; preserve earlier-phase work in shared files and lockfiles.

## Completion Criteria

- A participant can send one valid JPEG/PNG/WebP image up to `10_000_000` bytes, 8 megapixels, and 8192 pixels per side in a chat; the message and attachment metadata persist, while normalized bytes reside in the Docker `uploads_data` volume.
- A user can upload, replace, and remove their own valid JPEG/PNG/WebP avatar within the same byte and decoded-dimension limits from the profile modal; avatar metadata is nullable and existing accounts remain valid without migration backfill.
- Avatar bytes are visible under the same access rule as the existing public profile; only the owner can change them. Chat attachment bytes remain restricted to chat participants.
- Message history, realtime delivery, chat-list preview, and phase 6 in-app notifications represent an image without exposing its storage key or user-provided filename.
- Only participants can fetch the image bytes; unsupported, malformed, or spoofed types, absent files, and oversized byte/dimension uploads return safe common API errors.
- Upload staging and DB/file failures clean request-owned files and rows; existing text sends, acknowledgements, and message history remain compatible.
- Restarting the local backend preserves uploaded chat images and avatars; no public static directory, extra backend instance, cloud storage, or Redis Adapter is added.
- Backend unit/E2E checks, frontend lint/build, Compose validation, and the two-profile browser flow pass.

## Recovery

- The schema migration is additive. Revert application code without dropping attachment metadata or deleting the `uploads_data` volume.
- If validation or persistence fails during a request, remove only that request's staging/final file and roll back its message/attachment transaction.
- If a process terminates between the filesystem move and database commit, an unreferenced generated file may remain. Do not delete user files automatically by age; report the generated-key-only orphan for a later safe reconciliation step.
- If an attachment row points to a missing file, keep message history available and return the common 404 error for that image. Do not expose local paths or turn a missing image into an authorization bypass.
- If avatar upload/replacement fails, keep the previous avatar metadata and bytes available; clean only the newly staged/generated request-owned file. If avatar metadata points to missing bytes, return the safe image-not-found response and keep the profile/chat list readable with its fallback avatar.
- If images disappear after container recreation, verify the named volume is mounted at `/app/uploads`; never solve it by mounting the directory publicly or storing image bytes in PostgreSQL.


> Implementation and verification are complete. The plan’s pre-implementation red-test expectations were not run; the checks were run against the completed code. Commit remains unchecked to keep Phase 6 work in shared files out of a Phase 7 commit.
