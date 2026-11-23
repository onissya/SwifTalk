# SwifTalk backend

NestJS API and Socket.IO server. Local demo infrastructure is defined in the repository-root `docker-compose.yml`.

## Configuration

Copy `.env.example` to `.env` for a local standalone backend. `DATABASE_URL`, `JWT_SECRET`, `REDIS_URL`, and `FRONTEND_ORIGIN` are required. `HOST` defaults to `0.0.0.0` for container networking and `PORT` defaults to `4000`. Never commit real credentials.

The Docker Compose stack reads the root `.env`; its frontend/backend ports are bound to `127.0.0.1`. PostgreSQL and Redis are internal services.

## Health endpoints

- `GET /health` is liveness and reports whether the HTTP process is running.
- `GET /health/ready` checks PostgreSQL and Redis. It returns HTTP 503 if either dependency is unavailable, with only safe status values.

## API errors

HTTP errors use `{ statusCode, code, message, path, timestamp }`. Successful response bodies remain endpoint-specific. Unexpected server errors return a generic message; internal exception details are not sent to clients.

## Development checks

```powershell
npm ci
npm run build
npm test -- --runInBand
npm run test:e2e -- --runInBand
```

Database migrations run automatically when the Compose backend starts. Do not rewrite a migration after it has been applied; add a forward migration instead. Preserve local database volumes and test migration failures only against disposable databases.

The current worktree already contains edits to the two historical participant migrations (`20260312065023_add_chat_partisipants` and `20260312184712_add_chat_partisipants`). The full chain was verified on an empty disposable PostgreSQL database. Before using a database that may have been migrated before these edits, run `npx prisma migrate status`; if it reports a checksum mismatch, stop and back up the database before resolving the migration history.
