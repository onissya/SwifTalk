# Phase 7 Photo Attachments Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let chat participants send and view JPEG, PNG, and WebP images up to 10,000,000 bytes, stored in a local Docker volume and accessible only to chat participants.

**Architecture:** Store image bytes on the backend filesystem and attachment metadata in PostgreSQL, linked to a normal persisted message. Use an authenticated, CSRF-protected multipart HTTP upload and a separately authorized image-read endpoint; include only safe attachment metadata in history and Socket.IO events. Mount the storage directory as a named Docker volume and never expose it as a static public directory.

**Tech Stack:** NestJS 11, TypeScript, Multer 2.5.0 through `@nestjs/platform-express`, Prisma 7, PostgreSQL 16, Socket.IO 4.8.3, Next.js 16 App Router, React 19, Jest, Supertest, Docker Compose.

**Spec:** `docs/SWIFTALK-MVP-ROADMAP.md`, sections “Target MVP”, “Фаза 7. Фотографии”, “Правила завершения каждой фазы”, and “Фаза 9. Тестирование и стабилизация”. Depends on completed phases 3–6 and their accepted message, authorization, realtime, and test-runner contracts.

## Global Constraints

- Complete phases 3–6 first. At implementation start inspect their actual code and diffs; reconcile the planned paths and message types to the completed implementation without recreating or overwriting prior work.
- Keep phase 7 to one image per message, JPEG/PNG/WebP, a maximum size of exactly `10_000_000` bytes, and local storage. Do not add arbitrary file types, image albums, captions, cloud storage, or public deployment.
- Treat browser filename, extension, multipart MIME, and client-supplied chat ID as untrusted. Determine accepted type from file signature; accept only JPEG, PNG, and WebP. Derive stored extension and response MIME from that detected type.
- Generate storage keys with a cryptographically random UUID and canonical detected extension. Never use the supplied filename in a path, response, or log. Keep storage keys and filesystem paths out of API responses, message events, errors, and logs; translate filesystem failures to the common safe error shape.
- Authenticate uploads with the existing HttpOnly-cookie JWT and CSRF protections. Check chat membership before Multer writes the temporary upload; recheck membership in the message service. Check membership again for every image read.
- Enforce the size and multipart limits in Multer on the server; a frontend `accept` attribute and size check are usability aids only. Return the project's common API error shape for missing, unsupported, oversized, and unauthorized uploads.
- Keep the storage directory outside the frontend and serve no static directory. The image endpoint returns only bytes with an allowlisted JPEG/PNG/WebP signature, with detected `Content-Type`, `X-Content-Type-Options: nosniff`, and `Cache-Control: private, no-store`.
- Do not store image bytes in PostgreSQL. Commit message and attachment metadata in one Prisma transaction; if file movement or that transaction fails, remove temporary/final files created by that request. Never delete pre-existing user files during request cleanup.
- Preserve the existing text-only `CreateMessageDto` limits and successful response fields. Photo-only messages store `content: ''`; add `attachment: AttachmentSummary | null` to history, upload response, and `new_message` payloads, with `null` for text-only messages. Never expose internal `storageKey`.
- Reuse phase 6 chat/message notification behavior: image-only chat-list and in-app notification previews show the fixed text “Фото”; send realtime message and notification events only after persistence, and exclude the sender from notification recipients.
- Run the demo locally on one computer through Docker Compose. PostgreSQL, Redis, and image files stay internal to Docker; the application remains bound to localhost. Do not reset existing database or Docker volumes.
- Use a dedicated `swiftalk_phase7_test` PostgreSQL database and Redis logical DB 3 for E2E. Point test uploads at an isolated temporary directory in the test container, never at the demo's `uploads_data` volume. Clean only files and rows created by each test; never drop/reset databases or volumes.
- Phase 7 adds no additional backend instance, Redis Adapter, or distributed file-storage mechanism; those remain outside this phase. Photo support does not block the already working MVP Core/Extended demo.
- Preserve unrelated worktree changes and stage only phase 7-owned hunks after reviewing staged diffs.

## Review Focus

- A non-participant uploads or requests an image by a guessed attachment ID: return the existing safe forbidden response and no file bytes; cover the membership guard and authenticated-read tests in Tasks 2 and 4.
- A user sends HTML/SVG or a file with a forged MIME/extension: reject unsupported signatures and never derive MIME or storage path from client metadata; cover signature and filename cases in Tasks 1–2 and E2E in Task 4.
- A request is exactly at or one byte over the size limit: accept at most `10_000_000` bytes and return 413 above it without leaving a file or message; cover the boundary in Tasks 2 and 4.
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
- `AttachmentSummary = { id: number; mimeType: 'image/jpeg' | 'image/png' | 'image/webp'; sizeBytes: number }`. `ChatMessage.attachment` is this value or `null`. `storageKey`, original filename, and disk path are server-only.
- A photo-only `ChatMessage` has `content: ''`, one attachment, and the usual message ID, chat ID, sender ID, and timestamp. Existing text messages retain their content and receive `attachment: null` in API/history/event projections.
- The existing `new_message` event carries this additive safe message shape. The existing phase 6 `message_notification` event uses preview “Фото” for photo-only messages.
- Upload failure contracts: missing file or malformed/unexpected multipart field -> 400; invalid/unsupported bytes -> 415; file larger than `10_000_000` bytes -> 413; non-participant -> the existing 403 contract. No failure response contains a local path or original filename.

## File Map

- `messenger-backend/prisma/schema.prisma`, new `messenger-backend/prisma/migrations/20261130130000_phase7_image_attachments/migration.sql`: one optional `MessageAttachment` per `Messages` row, with unique `messageId`, generated `storageKey`, detected `mimeType`, and `sizeBytes`; cascade metadata deletion with message deletion.
- New `messenger-backend/src/attachments/attachment-storage.service.ts`, `src/attachments/attachment-storage.service.spec.ts`: bounded signature allowlist, generated safe keys, staging/final file operations, and request-owned cleanup.
- `messenger-backend/src/messages/messages.controller.ts`, `src/messages/messages.service.ts`, `src/messages/messages.service.spec.ts`, `src/chat/chat.service.ts`, `src/chat/chat.service.spec.ts`: guarded multipart upload, photo message transaction, membership-protected binary response, attachment projection in history, and photo chat-list previews.
- New `messenger-backend/src/messages/guards/chat-participant.guard.ts` and `src/messages/multer-exception.filter.ts`: reject upload before the file interceptor writes bytes and map Multer size errors into the common 413 response.
- `messenger-backend/src/realtime/realtime.service.ts`, `src/realtime/realtime.service.spec.ts`: broadcast safe image-message data and the fixed photo notification preview after commit.
- `frontend/lib/api.ts`, `frontend/lib/types.ts`: multipart upload and authenticated blob-fetch helpers plus `AttachmentSummary`/`ChatMessage` types.
- `frontend/components/chat-view.tsx`, `frontend/components/chat-list.tsx`, `frontend/app/globals.css`: image selection/upload state, inline photo rendering, safe loading/error UI, and the “Фото” preview in lists.
- `messenger-backend/Dockerfile`, `docker-compose.yml`, `.env.example`, `messenger-backend/.env.example`, `messenger-backend/.gitignore`, `messenger-backend/package.json`, `messenger-backend/package-lock.json`: writable backend storage directory, named `uploads_data` volume, configured storage path, direct `multer@2.5.0` and `@types/multer@2.3.0` dependencies, and exclusion of local upload files from Git.
- `docker-compose.phase4-test.yml`, new `messenger-backend/test/phase7-attachments.e2e-spec.ts`: isolated phase 7 database/Redis and E2E upload/access/size/cleanup coverage.
- `README.md`, `frontend/README.md`, `messenger-backend/README.md`, and the Phase 9 transfer note in `docs/SWIFTALK-MVP-ROADMAP.md`: local photo behavior, limits, authenticated access, volume persistence, and the requirement to transfer the media volume alongside a future PostgreSQL dump.

## Tasks

### Task 1: Add attachment metadata and safe local storage

**Files:**
- Modify: `messenger-backend/prisma/schema.prisma`
- Create: `messenger-backend/prisma/migrations/20261130130000_phase7_image_attachments/migration.sql`
- Create/test: `messenger-backend/src/attachments/attachment-storage.service.ts`, `src/attachments/attachment-storage.service.spec.ts`
- Modify: `messenger-backend/src/messages/messages.module.ts`
- Modify: `messenger-backend/package.json`, `messenger-backend/package-lock.json`

**Interfaces:**
- Produces: `AllowedImageMime = 'image/jpeg' | 'image/png' | 'image/webp'`; `ValidatedImageUpload = { temporaryPath: string; sizeBytes: number; mimeType: AllowedImageMime; extension: 'jpg' | 'png' | 'webp' }`; `validate(file: Express.Multer.File): Promise<ValidatedImageUpload>`, `store(upload: ValidatedImageUpload): Promise<string>` returning a generated storage key, `openReadStream(storageKey: string): Promise<import('node:fs').ReadStream>`, and `removeRequestFiles(temporaryPath: string, storageKey?: string): Promise<void>`.
- `Messages.attachment` is optional one-to-one. `MessageAttachment` has `id`, unique `messageId`, unique generated `storageKey`, MIME string constrained in service to the three allowed values, and `sizeBytes`.

- [ ] **Step 1: Declare the upload dependencies** from `messenger-backend`: run `npm install multer@2.5.0`, then `npm install --save-dev @types/multer@2.3.0`; expect Multer errors and `Express.Multer.File` to have direct, locked dependencies.
- [ ] **Step 2: Add storage service unit tests** for valid JPEG/PNG/WebP signatures, rejected SVG/text/unknown bytes with their staged temporary files removed, canonical UUID keys independent of the client filename, path-escape rejection, safe filesystem errors that omit paths/keys, startup cleanup limited to `.tmp`, and deletion limited to request-owned staged/final files.
- [ ] **Step 3: Run the focused storage tests** with `cd messenger-backend; npm test -- --runInBand attachment-storage.service.spec.ts`; expect the new service cases to fail before implementation.
- [ ] **Step 4: Add the `MessageAttachment` Prisma relation and additive migration.** Set `Messages.attachment` to an optional one-to-one relation; make `messageId` unique and set the required attachment-to-message relation to `onDelete: Cascade` in Prisma and `ON DELETE CASCADE` in SQL. Add no binary column, backfill, or change to existing message rows.
- [ ] **Step 5: Implement `AttachmentStorageService.validate(file)`** using bounded Node filesystem reads. Accept JPEG signature `FF D8 FF`, the full eight-byte PNG signature, and RIFF/WEBP markers; derive MIME/extension from detected bytes, ignore the supplied filename/extension/MIME, and return the exact `ValidatedImageUpload` shape above. Reject unknown signatures and any file whose actual size exceeds `10_000_000` bytes. On validation failure, remove only `file.path` (the request's server-generated Multer staging path), so rejected uploads do not leave temporary files.
- [ ] **Step 6: Implement `AttachmentStorageService.store(upload)` and cleanup**. Generate a `crypto.randomUUID()` storage key with the canonical extension, move only the validated staged file under the storage root, and return the key. Resolve all paths under the configured root and reject keys outside the generated-key format. If moving fails, remove any partial final file created by that attempt. `removeRequestFiles` deletes only the supplied staged file and optional key created by this request, and treats already-missing request-owned paths as successfully cleaned.
- [ ] **Step 7: Implement `AttachmentStorageService.openReadStream(storageKey)`** to validate the generated-key format, resolve under the configured root, and open only that file; resolve only after the stream's `open` event and reject on an earlier error so `ENOENT` maps to the storage not-found result without exposing the path. Parse attachment IDs as positive integers at the controller boundary before querying metadata.
- [ ] **Step 8: Configure the storage service** with an absolute `UPLOAD_STORAGE_DIR` (default `/app/uploads`); create the root and private `.tmp` staging directory with restrictive permissions. Use random temporary names, cap each upload at `10_000_000` bytes, and remove stale files from `.tmp` at startup before accepting requests; phase 7 runs one backend instance.
- [ ] **Step 9: Validate the Prisma schema and migration** with `cd messenger-backend; npx prisma validate`; expected: the optional one-to-one relation is valid and the migration changes only the new attachment table/index/foreign key.
- [ ] **Step 10: Rerun storage unit tests** with `cd messenger-backend; npm test -- --runInBand attachment-storage.service.spec.ts`; expected: accepted signatures map to canonical MIME/extensions, invalid types are rejected, and cleanup cannot escape the storage root or delete unrelated files.

### Task 2: Upload and persist an authorized photo message

**Files:**
- Modify/test: `messenger-backend/src/messages/messages.controller.ts`, `src/messages/messages.service.ts`, `src/messages/messages.service.spec.ts`
- Create/test: `messenger-backend/src/messages/guards/chat-participant.guard.ts`, `src/messages/multer-exception.filter.ts`
- Modify/test: `messenger-backend/src/realtime/realtime.service.ts`, `src/realtime/realtime.service.spec.ts`

**Interfaces:**
- Produces: `MessagesService.createImageMessage(userId: number, chatId: number, file: Express.Multer.File): Promise<ChatMessage>`.
- Produces: `POST /messages/chat/:chatId/image` with field name `file`; server limits `files: 1`, `fields: 0`, `parts: 1`, `fileSize: 10_000_000`.
- Produces `ChatMessage.attachment: AttachmentSummary | null`; photo-only message has empty `content`, detected MIME, byte size, and normal persisted IDs/timestamp.

- [ ] **Step 1: Add message-service tests** named `creates_image_message_for_chat_member`, `rejects_image_upload_for_non_member`, `stores_empty_content_for_photo_only_message`, `updates_chat_last_message_and_sender_read_marker`, `rolls_back_metadata_and_file_on_transaction_failure`, `does_not_notify_favorites_sender`, `does_not_fail_upload_when_notification_emit_fails`, and `emits_image_message_after_commit`. Assert notifications target other participants only, the preview is “Фото”, and storage paths never appear in the event.
- [ ] **Step 2: Run the focused message tests** with `cd messenger-backend; npm test -- --runInBand messages.service.spec.ts`; expect new image cases to fail before implementation.
- [ ] **Step 3: Add `ChatParticipantGuard`** for the upload route. Parse positive `chatId` from the URL and check authenticated `request.user.userId` before `FileInterceptor` runs; return the existing 403 contract for non-members and do not write a temp file.
- [ ] **Step 4: Configure the upload endpoint** with a private disk-backed Multer staging path, `FileInterceptor('file')`, and the exact limits in the interface. Map Multer `LIMIT_FILE_SIZE` to 413 and other malformed/unexpected multipart errors to 400 using the common API error shape; return 400 if the file field is absent and 415 for unsupported signatures. Confirm Multer removes any partial staged file when it aborts an oversized request.
- [ ] **Step 5: Implement `MessagesService.createImageMessage(userId, chatId, file)`** to recheck membership, validate and store the file, then create the message plus attachment metadata in one Prisma transaction. Apply the same monotonic sender read-marker and `chat.lastMessageAt` updates as text messages. If validation, file movement, or the transaction fails, remove only this request's temporary/final file; do not persist a message on failure.
- [ ] **Step 6: Return and broadcast the safe message projection** only after commit. Include attachment ID/MIME/size but omit `storageKey` and the original filename; emit `new_message` using the established realtime service and send the phase 6 “Фото” notification as best-effort so a notification error cannot fail the persisted upload response. Keep text `CreateMessageDto` and its endpoint unchanged.
- [ ] **Step 7: Rerun focused tests and build** with `cd messenger-backend; npm test -- --runInBand messages.service.spec.ts realtime.service.spec.ts` and `cd messenger-backend; npm run build`; expected: members receive one persisted photo message, non-members receive none, and failed writes leave no row or file.

### Task 3: Authorize image reads and include attachments in history

**Files:**
- Modify/test: `messenger-backend/src/messages/messages.controller.ts`, `src/messages/messages.service.ts`, `src/messages/messages.service.spec.ts`
- Modify/test: `messenger-backend/src/chat/chat.service.ts`, `src/chat/chat.service.spec.ts`
- Modify: `frontend/lib/types.ts`

**Interfaces:**
- Produces: `GET /messages/attachments/:attachmentId`, authenticated with the existing cookie; checks membership against the attachment's message/chat before opening the file.
- Produces: history/event attachment summary `{ id, mimeType, sizeBytes }`; never returns storage keys, absolute paths, or the upload filename.

- [ ] **Step 1: Add image-read and projection tests** named `streams_image_to_chat_member`, `denies_image_to_non_member`, `does_not_expose_storage_key_in_history`, `returns_not_found_for_missing_file`, and `keeps_history_available_when_image_file_is_missing`.
- [ ] **Step 2: Run the focused read tests** with `cd messenger-backend; npm test -- --runInBand messages.service.spec.ts`; expect the new route and projection cases to fail before implementation.
- [ ] **Step 3: Extend chat history queries and `ChatMessage` types** to include `attachment: AttachmentSummary | null` for old and new messages. Update the chat-list latest-message projection to use “Фото” when content is empty and a photo attachment exists; preserve existing text previews and pagination ordering.
- [ ] **Step 4: Implement the protected image-read route**. Load attachment metadata by numeric ID, check current user membership in the associated chat before touching storage, reject any stored MIME outside `AllowedImageMime`, call `AttachmentStorageService.openReadStream(storageKey)`, and return the bytes with the allowlisted MIME, `nosniff`, `private, no-store`, and inline disposition headers.
- [ ] **Step 5: Handle missing storage bytes safely** by returning the common 404 response without leaking the key/path; do not delete the database row or make history loading fail.
- [ ] **Step 6: Verify backend history/read behavior** with `cd messenger-backend; npm test -- --runInBand messages.service.spec.ts chat.service.spec.ts`; expected: members can load metadata and bytes, outsiders get no bytes, and text-only summaries remain unchanged except for `attachment: null`.

### Task 4: Add isolated attachment E2E coverage and Docker persistence

**Files:**
- Create: `messenger-backend/test/phase7-attachments.e2e-spec.ts`, guarded by `PHASE7_TEST_DATABASE_URL`
- Modify: `docker-compose.phase4-test.yml`, `docker-compose.yml`, `messenger-backend/Dockerfile`
- Modify: `messenger-backend/.env.example`, root `.env.example`, `messenger-backend/.gitignore`

**Interfaces:**
- E2E uses `swiftalk_phase7_test`, Redis DB 3, and a test-only `UPLOAD_STORAGE_DIR` under the backend-test container's temporary filesystem. It never mounts or writes the demo `uploads_data` volume.
- Demo backend stores files at `/app/uploads`, mounted from named volume `uploads_data`; only the backend container mounts it.

- [ ] **Step 1: Add guarded E2E cases** named `uploads_and_reads_image_as_member`, `broadcasts_image_message_to_other_chat_socket`, `denies_non_member_upload_and_read`, `rejects_upload_without_csrf_token`, `returns_safe_not_found_for_missing_image_file`, `uses_detected_type_instead_of_client_metadata`, `rejects_svg_and_unsupported_signature`, `rejects_image_above_10000000_bytes`, and `accepts_image_at_10000000_bytes`. Require database name `swiftalk_phase7_test` and Redis URL path `/3` before importing `AppModule`; create two participants, an outsider, and a chat using separate authenticated cookie agents. Obtain CSRF cookie/token through the existing endpoint for state-changing test requests. For the missing-file case, remove only the file created by that test after persisting its message, then assert history still loads and image read returns the common 404 shape. Assert denied/CSRF-rejected uploads create no temp file and error responses omit filenames and filesystem paths; close test sockets, delete test-owned files first, then messages (cascading attachment rows), participants, chats, and users, and remove only this suite's Redis keys.
- [ ] **Step 2: Add the Compose test environment** with `PHASE7_TEST_DATABASE_URL` and `DATABASE_URL` pointing to `swiftalk_phase7_test`, `REDIS_URL=redis://redis:6379/3`, `UPLOAD_STORAGE_DIR=/tmp/swiftalk-phase7-uploads`, and the existing phase 4 test-only JWT/CSRF secrets. Publish no ports and do not mount `uploads_data` into `backend-test`.
- [ ] **Step 3: Configure persistent demo storage** by creating `/app/uploads` in the runtime image, ensuring it is writable by the existing `node` user, adding the Compose named volume `uploads_data:/app/uploads` to `backend`, and declaring the named volume. Keep the backend port localhost-bound and do not mount storage into `frontend`.
- [ ] **Step 4: Configure local paths and Git exclusion**: set `UPLOAD_STORAGE_DIR=/app/uploads` in Compose and the Docker environment example; set `UPLOAD_STORAGE_DIR=./uploads` in the backend local-development example and ignore `/uploads/` in `messenger-backend/.gitignore`.
- [ ] **Step 5: Prepare only the phase 7 test database**: start the internal Postgres/Redis services, create `swiftalk_phase7_test` only if absent, then run `npx prisma migrate deploy` through `backend-test`. Verify the runner targets only that database and isolated test storage; do not drop/reset volumes.
- [ ] **Step 6: Run the phase 7 E2E suite** with `docker compose --profile phase4-test -f docker-compose.yml -f docker-compose.phase4-test.yml run --rm backend-test npm run test:e2e -- --runInBand phase7-attachments.e2e-spec.ts`; expected: allowlisted valid images pass, exact size boundary is enforced, and unauthorized/failed requests leave no test-owned files or rows.
- [ ] **Step 7: Validate both Compose configurations** with `docker compose config` and `docker compose --profile phase4-test -f docker-compose.yml -f docker-compose.phase4-test.yml config`; confirm only the demo backend mounts `uploads_data`, test services publish no ports, and the E2E target retains Jest and `socket.io-client`.

### Task 5: Send and display photos in the chat UI

**Files:**
- Modify: `frontend/lib/api.ts`, `frontend/lib/types.ts`
- Modify: `frontend/components/chat-view.tsx`, `frontend/components/chat-list.tsx`, `frontend/app/globals.css`

**Interfaces:**
- Produces: `uploadChatImage(chatId: number, file: File): Promise<ChatMessage>` using multipart `file`, credentials, and CSRF token without manually setting the multipart `Content-Type` header.
- Produces: `fetchChatImage(attachmentId: number): Promise<Blob>` using authenticated fetch and the existing common API-error parsing.

- [ ] **Step 1: Add attachment API helpers and types**. For `FormData`, remove/omit any `Content-Type` header in `apiFetch` so the browser supplies its multipart boundary; keep the JSON default for other request bodies. Add `uploadChatImage` and `fetchChatImage` with `credentials: 'include'` and CSRF protection on upload.
- [ ] **Step 2: Add image selection and upload UI** with an `<input type="file">` restricted for convenience to JPEG/PNG/WebP. Reject files above `10_000_000` bytes in the client with a readable error, keep the selection on failure, and clear it only after a successful upload.
- [ ] **Step 3: Render persisted photo messages** using authenticated blob fetches and `URL.createObjectURL`; revoke blob URLs on replacement/unmount. Keep images bounded to the chat width, provide the alt text “Изображение в сообщении”, show loading/error states, and render `content` only when it is non-empty.
- [ ] **Step 4: Merge upload response and `new_message` by persisted message ID** so the sender sees one photo message, while other active chat participants see the same image through the established event and authorized fetch route.
- [ ] **Step 5: Show “Фото” in chat-list previews and in-app notification toasts** for image-only messages without exposing the original filename or filesystem key.
- [ ] **Step 6: Run frontend checks** with `cd frontend; npm run lint` and `cd frontend; npm run build`; expected: multipart helper passes lint/type checking and the chat UI compiles.

### Task 6: Document and verify the local photo flow

**Files:**
- Update: `README.md`, `frontend/README.md`, `messenger-backend/README.md`, `docs/SWIFTALK-MVP-ROADMAP.md`
- Manual verification: two authenticated browser profiles on the local Compose stack

**Interfaces:**
- Documentation describes allowed formats, the 10 MB decimal limit, access checks, the `uploads_data` volume, and that a future demo transfer must include this volume alongside the PostgreSQL dump.
- Produces: tested evidence that a participant can send/reload/view a photo and an outsider cannot fetch its bytes.

- [ ] **Step 1: Run backend unit/build/lint checks** with `cd messenger-backend; npm test -- --runInBand attachment-storage.service.spec.ts messages.service.spec.ts realtime.service.spec.ts chat.service.spec.ts`; `cd messenger-backend; npm run build`; and `cd messenger-backend; npm exec -- eslint "src/**/*.ts" "test/**/*.ts"`. Omit `--fix` because the existing backend lint script auto-edits files.
- [ ] **Step 2: Start the local demo** with `docker compose up -d --build postgres redis backend frontend`; confirm migrations apply and no existing database or volume is reset.
- [ ] **Step 3: Run the two-profile browser flow** with fictional accounts: send one JPEG, PNG, and WebP as separate photo-only messages; verify the recipient sees the photo over realtime; send an image into a different chat while the recipient is viewing another conversation and verify the in-app notification preview says “Фото”. Verify the image renders after upload and after navigating away and back; restart the backend container, reload the chat, and confirm the image bytes are fetched again from the volume. Send a text message and confirm it remains unchanged; confirm an outsider gets no image bytes and a forged MIME/extension and oversized upload show readable errors.
- [ ] **Step 4: Update the Phase 9 roadmap transfer note** to state that restoring a database containing image messages also requires transferring the matching `uploads_data` volume; do not add a transfer/backup implementation in phase 7.
- [ ] **Step 5: Review the phase 7 diff** against the plan and pre-phase worktree state. Confirm only the attachment table migration is added for this phase, all downloads check chat membership, no storage path or original filename is exposed, no static upload serving exists, and no phase 8 scaling code was introduced.
- [ ] **Step 6: Commit only phase 7-owned changes** after inspecting staged diffs; preserve earlier-phase work in shared files and lockfiles.

## Completion Criteria

- A participant can send one JPEG/PNG/WebP image up to `10_000_000` bytes in a chat; the message and attachment metadata persist, while bytes reside in the Docker `uploads_data` volume.
- Message history, realtime delivery, chat-list preview, and phase 6 in-app notifications represent an image without exposing its storage key or user-provided filename.
- Only participants can fetch the image bytes; unsupported or spoofed types, absent files, and oversized uploads return safe common API errors.
- Upload staging and DB/file failures clean request-owned files and rows; existing text sends, acknowledgements, and message history remain compatible.
- Restarting the local backend preserves uploaded images; no public static route, extra backend instance, cloud storage, or Redis Adapter is added.
- Backend unit/E2E checks, frontend lint/build, Compose validation, and the two-profile browser flow pass.

## Recovery

- The schema migration is additive. Revert application code without dropping attachment metadata or deleting the `uploads_data` volume.
- If validation or persistence fails during a request, remove only that request's staging/final file and roll back its message/attachment transaction.
- If a process terminates between the filesystem move and database commit, an unreferenced generated file may remain. Do not delete user files automatically by age; report the generated-key-only orphan for a later safe reconciliation step.
- If an attachment row points to a missing file, keep message history available and return the common 404 error for that image. Do not expose local paths or turn a missing image into an authorization bypass.
- If images disappear after container recreation, verify the named volume is mounted at `/app/uploads`; never solve it by mounting the directory publicly or storing image bytes in PostgreSQL.
