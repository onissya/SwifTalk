# SwifTalk backend

NestJS API and Socket.IO server. Local demo infrastructure is defined in the repository-root `docker-compose.yml`.

## Configuration

Copy `.env.example` to `.env` for a local standalone backend. Required values include `DATABASE_URL`, `JWT_SECRET`, `CSRF_SECRET`, `AUTH_COOKIE_SECURE`, `REDIS_URL`, and `FRONTEND_ORIGIN`. Generate independent 32-byte base64url values for the two secrets with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`. Set `AUTH_COOKIE_SECURE=false` for local HTTP. `HOST` defaults to `0.0.0.0` for container networking and `PORT` defaults to `4000`. Never commit real credentials.

The Docker Compose stack reads the root `.env`; its frontend/backend ports are bound to `127.0.0.1`. PostgreSQL and Redis are internal services.
`UPLOAD_STORAGE_DIR` defaults to `/app/uploads` in Docker. Compose mounts the
backend-only `uploads_data` volume there; local standalone runs can use
`./uploads`. This directory is not served statically and must not be mounted into
the frontend container.

## Health endpoints

- `GET /health` is liveness and reports whether the HTTP process is running.
- `GET /health/ready` checks PostgreSQL and Redis. It returns HTTP 503 if either dependency is unavailable, with only safe status values.

## API errors

HTTP errors use `{ statusCode, code, message, path, timestamp }`. Successful response bodies remain endpoint-specific. Unexpected server errors return a generic message; internal exception details are not sent to clients.
API responses use `Cache-Control: no-store` so authenticated account, chat, and message data is not retained by browser or intermediary caches.

## Authentication and users

- `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, and `GET /auth/me` provide the account flow.
- `GET /auth/csrf` sets the HttpOnly double-submit cookie and returns the request token. Send it in `X-CSRF-Token` on POST/PATCH requests; fetch a fresh token after login or logout.
- `GET /users/search?q=...` requires authentication. `GET /users/:username` is a public profile lookup and returns only the username and display name; it omits email and password data.
- `PATCH /users/me` updates only the signed-in account's name, theme, and notification preference.
- The JWT cookie is HttpOnly, SameSite=Lax, scoped to `/`, and expires after one hour. Logout clears the browser cookie; a copied JWT remains valid until expiry.

## Realtime messaging

Socket.IO authenticates only the `swifttalk_session` cookie and requires an
`Origin` exactly matching `FRONTEND_ORIGIN`; bearer tokens, query-string tokens,
and `handshake.auth` credentials are not accepted. The server disconnects
sockets when their JWT expires and revokes the signed-in user's sockets on
logout. Chat room joins, sends, and read markers require current membership.

`join_chat`, `leave_chat`, `send_message`, and `read_messages` return
acknowledgements with `{ ok: true, ... }` or a safe
`{ ok: false, error: { code, message } }` result. Persisted messages are
broadcast as `new_message`; persisted read markers are broadcast as
`messages_read`. Clients reconcile history from the HTTP API after reconnect.
Authenticated sockets register Redis presence leases and refresh them every
15 seconds; leases expire after 45 seconds and a 15-second sweeper persists
`User.lastSeenAt` after the final connection closes or expires. Chat summaries
add peer presence; Redis outages return `unknown` without disconnecting
messaging sockets. Online/offline events are sent only to authenticated users
who share a chat with the account, not globally. Error responses do not expose tokens, exception details, or
message contents. The local MVP runs one Socket.IO server instance; Redis
Adapter and multi-instance fan-out are out of scope.

Phase 6 adds authenticated `POST /chat/favorites`, an owner-only Favorites
chat, temporary `typing_start` / `typing_stop` events, and private
`message_notification` events after message commit. Typing broadcasts contain
only `chatId` and `userId`; message notifications contain an 80-code-point
plain-text preview and go only to other participants' private user rooms.
Notification delivery is best-effort and does not change message persistence or
acknowledgements.

The isolated realtime E2E stack and its PowerShell commands are documented in
the repository-root README under “Локальные realtime E2E-тесты”. It uses its
own Compose project, volumes, secrets, `swiftalk_phase5_test` database, and
Redis logical database 1.

Phase 6 E2E uses `swiftalk_phase6_test` and Redis logical database 2. Create that
database inside the isolated test PostgreSQL container only if absent, apply
the additive Favorites migration with `prisma migrate deploy`, then run only
`phase6-extended.e2e-spec.ts`. The suite guard rejects other database names or
Redis logical databases; it does not drop databases, volumes, or demo data.

Phase 7 E2E runs through `docker-compose.phase7-test.yml` and Compose project
`swiftalk-phase7`. It uses `swiftalk_phase7_test`, Redis logical database 3,
and `/tmp/swiftalk-phase7-uploads` inside the test container; it does not mount
the demo media volume. The runner applies migrations and runs
`phase7-attachments.e2e-spec.ts`. Keep this project name to avoid reusing demo
Compose service names. Test database and Redis volumes are retained between runs.

Photo uploads use `POST /messages/chat/:chatId/image` with multipart field `file`
and a CSRF token. Only valid JPEG, PNG, and WebP images are accepted, up to
10,000,000 bytes, 8 megapixels, and 8192 pixels per side. The backend decodes
and re-encodes each image before storing it. `GET /messages/attachments/:id`
requires chat membership and returns private, non-cacheable image bytes. Avatar upload/removal use
`POST /users/me/avatar` and `DELETE /users/me/avatar`; public avatar bytes are
served from `GET /users/:username/avatar` with the same visibility as the public
profile. Responses expose only a same-origin avatar URL and safe attachment
metadata, never filesystem paths, upload names, or storage keys.

## Development checks

```powershell
npm ci
npm run build
npm test -- --runInBand
npm run test:e2e -- --runInBand
```

Database migrations run automatically when the Compose backend starts. Do not rewrite a migration after it has been applied; add a forward migration instead. Preserve local database volumes and test migration failures only against disposable databases.

The current worktree already contains edits to the two historical participant migrations (`20260312065023_add_chat_partisipants` and `20260312184712_add_chat_partisipants`). The full chain was verified on an empty disposable PostgreSQL database. Before using a database that may have been migrated before these edits, run `npx prisma migrate status`; if it reports a checksum mismatch, stop and back up the database before resolving the migration history.

\n
