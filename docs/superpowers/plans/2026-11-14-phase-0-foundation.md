# SwifTalk Phase 0: Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the current SwifTalk repository start as a reproducible, local-only Docker Compose stack with PostgreSQL, Redis, NestJS, and Next.js, and expose a health endpoint through localhost.

**Architecture:** Docker Compose runs four services on one private network: `postgres`, `redis`, `backend`, and `frontend`. PostgreSQL and Redis are reachable by service name from the backend container; Phase 0 only establishes and verifies that service contract. Frontend and backend ports are published on host loopback only; PostgreSQL and Redis are not published. Phase 0 normalizes the existing JWT secret configuration and records the future HttpOnly-cookie security contract, but authentication behavior, CSRF enforcement, Redis Presence behavior, Socket.IO changes, and chat features remain in later phases.

**Tech Stack:** Docker Compose, `postgres:16-alpine`, `redis:7-alpine`, `node:22-alpine`, NestJS 11, Next.js 16, Prisma 7, PostgreSQL, Redis.

**Spec:** `docs/SWIFTALK-MVP-ROADMAP.md` — sections «Фаза 0. Подготовка проекта» and «Правила завершения каждой фазы».

## Global Constraints

- The stack must start with `docker compose up --build`.
- Compose services are exactly `postgres`, `redis`, `backend`, and `frontend`.
- Frontend listens on container port `3000` and backend listens on container port `4000`.
- Backend and frontend bind inside their containers; Compose publishes ports only on host `127.0.0.1` so the browser opens `http://localhost:3000` and API `http://localhost:4000` on the same computer.
- PostgreSQL and Redis are not published to the host network; inspect them through `docker compose exec`.
- Compose supplies `DATABASE_URL` and `REDIS_URL` to the backend; Phase 0 does not yet implement Redis client logic, and no runtime connection string or credential is committed. A non-secret build-only placeholder is allowed only for Prisma client generation.
- Redis is started in Phase 0 but Presence logic and the Socket.IO Redis Adapter are implemented in later phases.
- The existing frontend starter page and backend routes must continue to build and start.
- Do not add authentication, chat UI, file uploads, or business features in this phase.
- Do not issue or consume authentication cookies in this phase; `credentials: true` only reserves the CORS contract for the later HttpOnly-cookie phase.
- Future cookie-authenticated state-changing routes must have an explicit CSRF strategy and exact Origin allowlist before they are considered complete.
- `.env*` files and secrets must remain ignored by Git, with only `.env.example` committed; no real secrets may enter a Docker build context, image layer, or log.
- Phase 0 uses plain HTTP only for local test data on one computer; public deployment and real data require a separate deployment plan with HTTPS and production cookie settings.

## Review Focus

- Service readiness: backend must not run migrations before PostgreSQL is healthy, and the Compose health checks must report the correct state.
- Local-only binding: published frontend/backend host ports bind to `127.0.0.1`; PostgreSQL and Redis remain private to the Docker network.
- Environment contract: the backend must receive the container service names (`postgres`, `redis`) rather than `localhost`; browser-facing URLs use `http://localhost:3000` and `http://localhost:4000` on the host.
- Migration repeatability: running the backend startup command twice must leave the database in the same migrated state without creating duplicate migration effects.
- Secret and build hygiene: `.env` must not enter the build context or Git status, while the application images must still build from a clean checkout.
- Auth configuration consistency: every existing JWT consumer must read the single `JWT_SECRET` variable, and startup errors must identify only the missing variable name, never its value.
- Credentialed-origin rejection: the configured frontend origin receives CORS credentials, while an untrusted origin receives no credentialed CORS headers.
- Future cookie boundary: the plan must state that HttpOnly, SameSite, production-only Secure, and CSRF controls are prerequisites for the later auth phase.

---

### Task 1: Define the Compose topology and environment contract

**Files:**
- Create: `docker-compose.yml`
- Create: `.env.example`
- Modify: `.gitignore`

**Interfaces:**
- Consumes: existing `frontend/package.json`, `messenger-backend/package.json`, `messenger-backend/prisma.config.ts`, and the current Prisma migrations.
- Produces: Compose service names `postgres`, `redis`, `backend`, `frontend`; environment keys `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `JWT_SECRET`, `FRONTEND_ORIGIN`, and `NEXT_PUBLIC_API_URL`.

- [ ] **Step 1: Write the Compose configuration test**

Create the minimal `.env` from `.env.example`, then validate the Compose model:

~~~powershell
Copy-Item .env.example .env
docker compose config
~~~

Expected: exit code `0`, four services named `postgres`, `redis`, `backend`, and `frontend`, and no unresolved variables.

- [ ] **Step 2: Implement the environment contract**

Create `.env.example` with these development defaults:

~~~dotenv
POSTGRES_DB=swiftalk
POSTGRES_USER=swiftalk
POSTGRES_PASSWORD=swiftalk_dev_password
JWT_SECRET=replace-with-a-local-development-secret
FRONTEND_ORIGIN=http://localhost:3000
NEXT_PUBLIC_API_URL=http://localhost:4000
~~~

Document that `FRONTEND_ORIGIN=http://localhost:3000` and `NEXT_PUBLIC_API_URL=http://localhost:4000` are used by the browser on the same host. Access from other devices on the LAN is out of scope.

- [ ] **Step 3: Implement `postgres` and `redis` services**

In `docker-compose.yml`:

- use `postgres:16-alpine` with the three `POSTGRES_*` variables;
- persist PostgreSQL data in a named volume `postgres_data`;
- use `redis:7-alpine` with append-only persistence;
- start Redis with the command `redis-server --appendonly yes`;
- persist Redis data in a named volume `redis_data`;
- add a PostgreSQL health check using `pg_isready`;
- add a Redis health check using `redis-cli ping`;
- do not publish PostgreSQL or Redis ports to the host; inspect both services through `docker compose exec`.

- [ ] **Step 4: Implement `backend` and `frontend` service contracts**

Configure:

- backend port mapping `127.0.0.1:4000:4000`;
- frontend port mapping `127.0.0.1:3000:3000`;
- backend `PORT=4000`, `HOST=0.0.0.0`;
- backend `DATABASE_URL` pointing to service `postgres`;
- backend `DATABASE_URL` uses `postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@postgres:5432/${POSTGRES_DB}?schema=public` at runtime;
- backend `REDIS_URL=redis://redis:6379`;
- backend `FRONTEND_ORIGIN` and `JWT_SECRET` from `.env`;
- frontend `NEXT_PUBLIC_API_URL` from `.env`;
- `NEXT_PUBLIC_API_URL` contains only a public HTTP URL and never a credential, token, or database connection string;
- backend dependency conditions on healthy `postgres` and `redis`;
- frontend dependency condition on healthy `backend`.

- [ ] **Step 5: Fix the root ignore rules**

Replace the root typo `ode_modules/` with `node_modules/`. Ignore `.env*`, then add an exception for `.env.example` so local variants such as `.env.local` and `.env.production` cannot be tracked accidentally. Do not ignore `.env.example`.

- [ ] **Step 6: Re-run the configuration test**

Run:

~~~powershell
docker compose config
~~~

Expected: exit code `0`; service dependencies, ports, volumes, and environment values are visible in the rendered configuration.

- [ ] **Step 7: Commit the topology**

~~~powershell
git add docker-compose.yml .env.example .gitignore
git commit -m "chore: define local compose environment"
~~~

### Task 2: Add reproducible frontend and backend images

**Files:**
- Create: `frontend/Dockerfile`
- Create: `frontend/.dockerignore`
- Create: `messenger-backend/Dockerfile`
- Create: `messenger-backend/.dockerignore`
- Modify: `messenger-backend/tsconfig.json`
- Modify: `docker-compose.yml`

**Interfaces:**
- Consumes: the service build contexts and environment contract from Task 1.
- Produces: a frontend image serving Next.js on `0.0.0.0:3000` and a backend image serving compiled NestJS on `0.0.0.0:4000`.

- [ ] **Step 1: Write the image build check**

Run before adding the Dockerfiles:

~~~powershell
docker compose build frontend backend
~~~

Expected: FAIL because the two build contexts do not yet contain Dockerfiles.

- [ ] **Step 2: Implement `frontend/Dockerfile`**

Use `node:22-alpine` with this sequence:

1. set `WORKDIR /app`;
2. copy `package.json` and `package-lock.json`;
3. run `npm ci`;
4. copy the frontend source;
5. declare `ARG NEXT_PUBLIC_API_URL` and expose it to `next build` because `NEXT_PUBLIC_*` values are compiled into the browser bundle;
6. run `npm run build`;
7. expose port `3000`;
8. set `NODE_ENV=production` for the runtime;
9. switch to the built-in non-root `node` user after the build;
10. run `npm run start -- --hostname 0.0.0.0 --port 3000`.

- [ ] **Step 3: Implement `messenger-backend/Dockerfile`**

Use `node:22-alpine` with this sequence:

1. set `WORKDIR /app`;
2. copy `package.json` and `package-lock.json`;
3. run `npm ci`;
4. copy `prisma`, `prisma.config.ts`, `src`, and the remaining backend source;
5. run `DATABASE_URL=postgresql://localhost:5432/swiftalk?schema=public npx prisma generate` during image build so generation does not require a live database; this is a build-only placeholder and must not contain a real credential;
6. run `npm run build`;
7. set `NODE_ENV=production` for the runtime;
8. switch to the built-in non-root `node` user after the build;
9. expose port `4000`;
10. use `npm run start:prod` as the default command.

The Compose command must run `npx prisma migrate deploy` before replacing the shell with `node dist/main` via `exec`.

Remove the incompatible `ignoreDeprecations: "6.0"` setting from `messenger-backend/tsconfig.json`; the locked TypeScript 5.x compiler rejects that value before compiling the application.

- [ ] **Step 4: Add Docker build exclusions**

Both `.dockerignore` files must exclude at least:

~~~text
node_modules
dist
.next
coverage
.env*
.git
~~~

- [ ] **Step 5: Connect the build contexts**

Set `build.context` to `./frontend` and `./messenger-backend`, pass `${NEXT_PUBLIC_API_URL}` as the frontend build argument with the same name, and keep the runtime commands and port mappings from Task 1.

- [ ] **Step 6: Run the image build check**

Run:

~~~powershell
docker compose build frontend backend
~~~

Expected: both images build successfully from a clean checkout without copying `.env` or host `node_modules` into the images.

- [ ] **Step 7: Commit the images**

~~~powershell
git add frontend/Dockerfile frontend/.dockerignore messenger-backend/Dockerfile messenger-backend/.dockerignore messenger-backend/tsconfig.json docker-compose.yml
git commit -m "build: add frontend and backend containers"
~~~

### Task 3: Add backend network configuration and process health

**Files:**
- Create: `messenger-backend/src/health/health.module.ts`
- Create: `messenger-backend/src/health/health.controller.ts`
- Create: `messenger-backend/src/configure-app.ts`
- Modify: `messenger-backend/src/app.module.ts`
- Modify: `messenger-backend/src/main.ts`
- Modify: `messenger-backend/src/auth/auth.module.ts`
- Modify: `messenger-backend/src/auth/jwt.strategy.ts`
- Create: `messenger-backend/src/auth/jwt.strategy.spec.ts`
- Modify: `messenger-backend/test/app.e2e-spec.ts`

**Interfaces:**
- Consumes: `PORT`, `HOST`, and `FRONTEND_ORIGIN` from the Compose environment.
- Produces: `GET /health` returning `{ status: "ok", service: "messenger-backend" }`; CORS allowing exactly the configured frontend origin with credentials; existing JWT consumers consistently reading `JWT_SECRET`.

- [ ] **Step 1: Write the failing health and CORS tests**

Extend `messenger-backend/test/app.e2e-spec.ts` with:

Before the `Test.createTestingModule` call, set `process.env.FRONTEND_ORIGIN = 'http://localhost:3000'` for deterministic CORS assertions. After `createNestApplication`, call the same exported `configureApp(app: INestApplication): void` function used by `main.ts`. The test process must receive a non-production `JWT_SECRET` through its test environment so the existing auth providers can initialize; do not print that value.

~~~typescript
it('/health (GET)', () =>
  request(app.getHttpServer())
    .get('/health')
    .expect(200)
    .expect({ status: 'ok', service: 'messenger-backend' }),
);

it('allows the configured frontend origin', () =>
  request(app.getHttpServer())
    .get('/health')
    .set('Origin', 'http://localhost:3000')
    .expect('access-control-allow-origin', 'http://localhost:3000')
    .expect('access-control-allow-credentials', 'true'),
);

it('does not grant credentialed CORS to an untrusted origin', async () => {
  const response = await request(app.getHttpServer())
    .get('/health')
    .set('Origin', 'http://evil.example');

  expect(response.headers['access-control-allow-origin']).toBeUndefined();
  expect(response.headers['access-control-allow-credentials']).toBeUndefined();
});
~~~

Create `messenger-backend/src/auth/jwt.strategy.spec.ts` with this unit-test contract:

~~~typescript
it('fails without JWT_SECRET', () => {
  const original = process.env.JWT_SECRET;
  delete process.env.JWT_SECRET;

  try {
    expect(() => new JwtStrategy()).toThrow('JWT_SECRET is not defined');
  } finally {
    if (original === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = original;
  }
});
~~~

The test must restore the original environment value even when the assertion throws.

- [ ] **Step 2: Run the tests to verify the new behavior fails**

Run inside the backend container after the image from Task 2 is available:

~~~powershell
docker compose run --rm backend npm run test:e2e -- --runInBand
docker compose run --rm --no-deps -e JWT_SECRET=test-only-secret backend npm test -- --runInBand
~~~

Expected: the e2e run fails before completion: depending on the current environment, app initialization may fail because `JWT_TOKEN` is missing, and after that mismatch is supplied `/health` still fails with `404` and the configured CORS headers are absent. The stale generated `GET /` assertion must be removed because the current `AppController` has no root route. The unit test fails because the current strategy reports the wrong variable name.

- [ ] **Step 3: Implement the health module**

Create `HealthController` with `GET /health` returning the exact object from the test. Register it through `HealthModule` and import that module in `AppModule`.

This endpoint checks process availability only. PostgreSQL and Redis readiness are verified by Compose health checks in Task 4; database and Redis business health checks belong to later phases.

- [ ] **Step 4: Normalize the JWT secret configuration**

Change `messenger-backend/src/auth/auth.module.ts` so `JwtModule.registerAsync` uses `configService.getOrThrow<string>('JWT_SECRET')`. Change `messenger-backend/src/auth/jwt.strategy.ts` so it reads `process.env.JWT_SECRET`. Keep the current `Authorization: Bearer` transport unchanged; this step only removes the `JWT_TOKEN`/`JWT_SECRET` mismatch. Fail startup if `JWT_SECRET` is missing, and include only the variable name in the error.

- [ ] **Step 5: Configure host, port, and strict CORS**

Create `configureApp(app: INestApplication): void` in `messenger-backend/src/configure-app.ts`. Move the existing global `ValidationPipe` setup into it and configure credentialed CORS with a callback that accepts requests with no Origin or an Origin exactly equal to `FRONTEND_ORIGIN`; reject every other Origin. Call `configureApp(app)` from `main.ts` and from the e2e setup.

Configure `main.ts` with:

- port from `Number(process.env.PORT ?? 4000)`;
- host from `process.env.HOST ?? '0.0.0.0'`;
- CORS origin from `FRONTEND_ORIGIN`, defaulting to `http://localhost:3000`;
- `credentials: true` for the future HttpOnly-cookie authentication flow.

The configured origin must be an exact value; do not support `*`, origin reflection, or a comma-separated wildcard list. This phase does not issue cookies or implement CSRF, but the future auth phase must add CSRF protection before any cookie-authenticated mutation is enabled.

Keep the existing global `ValidationPipe` settings unchanged.

- [ ] **Step 6: Run the tests to verify they pass**

Run:

~~~powershell
docker compose run --rm -e FRONTEND_ORIGIN=http://localhost:3000 backend npm run test:e2e -- --runInBand
docker compose run --rm --no-deps -e JWT_SECRET=test-only-secret backend npm test -- --runInBand
rg -n "JWT_TOKEN" messenger-backend/src
~~~

Expected: health route, allowed-origin CORS assertions, rejected-origin CORS assertions, and the JWT strategy unit test pass; the JWT search returns no matches because all existing consumers use `JWT_SECRET`.

- [ ] **Step 7: Commit the health and configuration contract**

~~~powershell
git add messenger-backend/src/health messenger-backend/src/configure-app.ts messenger-backend/src/app.module.ts messenger-backend/src/main.ts messenger-backend/src/auth/auth.module.ts messenger-backend/src/auth/jwt.strategy.ts messenger-backend/src/auth/jwt.strategy.spec.ts messenger-backend/test/app.e2e-spec.ts
git commit -m "feat: add backend health and security configuration"
~~~

### Task 4: Wire migrations, readiness checks, documentation, and local smoke test

**Files:**
- Create: `README.md`
- Modify: `docker-compose.yml`

**Interfaces:**
- Consumes: Docker images from Task 2 and `GET /health` from Task 3.
- Produces: a documented clean-start workflow, idempotent Prisma migration startup, container health status, and a localhost smoke-test procedure.

- [ ] **Step 1: Write the startup smoke-test checklist**

The checklist must verify:

~~~text
docker compose config
docker compose up --build -d
docker compose ps
Invoke-WebRequest http://localhost:4000/health
Invoke-WebRequest http://localhost:3000
docker compose exec postgres pg_isready -U swiftalk -d swiftalk
docker compose exec redis redis-cli ping
docker compose exec backend npx prisma migrate status
~~~

Expected results:

- Compose configuration exits with code `0`;
- all four services start;
- backend health returns HTTP `200`;
- frontend responds with HTTP `200` on port `3000`;
- PostgreSQL reports `accepting connections`;
- Redis reports `PONG`;
- Prisma reports no pending migrations.

- [ ] **Step 2: Wire backend startup migrations**

Set the backend Compose command to run:

~~~text
npx prisma migrate deploy && exec node dist/main
~~~

The command must use the container `DATABASE_URL` pointing at `postgres`, not `localhost`. Re-running the command must not create a second set of migrations.

- [ ] **Step 3: Add backend and frontend health checks**

Configure:

- backend health check with `test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:4000/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]`;
- frontend health check with `test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:3000').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]`;
- use the Node runtime's built-in `fetch`; do not assume `curl` or `wget` exists in `node:22-alpine`;
- `depends_on` conditions so frontend waits for healthy backend;
- PostgreSQL and Redis health checks from Task 1.

- [ ] **Step 4: Create the root runbook**

Create `README.md` with:

1. prerequisites: Docker Desktop and Git;
2. `Copy-Item .env.example .env` for PowerShell;
3. local startup command;
4. how to inspect logs and service status;
5. how to stop the stack;
6. local browser URLs `http://localhost:3000` and `http://localhost:4000`;
7. that host ports bind to `127.0.0.1` and access from another LAN device is not supported;
8. that PostgreSQL and Redis are private to the Docker network and are inspected through `docker compose exec`;
9. the Phase 0 auth boundary: no cookies are issued yet; the later HttpOnly-cookie phase must use `HttpOnly`, `SameSite`, production-only `Secure`, exact Origin validation, CSRF protection for mutations, and an explicitly documented Socket.IO handshake policy.

- [ ] **Step 5: Run the full smoke test**

Run:

~~~powershell
docker compose down
docker compose up --build -d
docker compose ps
Invoke-WebRequest http://localhost:4000/health
Invoke-WebRequest http://localhost:3000
docker compose exec postgres pg_isready -U swiftalk -d swiftalk
docker compose exec redis redis-cli ping
docker compose exec backend npx prisma migrate deploy
docker compose exec backend npx prisma migrate status
git check-ignore .env
git ls-files --error-unmatch .env
git check-ignore .env.local
git ls-files --error-unmatch .env.local
docker compose images backend
rg -n "HttpOnly|SameSite|Secure|CSRF|Socket.IO" README.md
~~~

Expected:

- all four services are running;
- backend health returns HTTP `200` and `status: ok`;
- frontend responds on port `3000`;
- PostgreSQL reports `accepting connections`;
- Redis reports `PONG`;
- the second `prisma migrate deploy` reports no new migrations;
- Prisma reports no pending migrations;
- `git check-ignore .env` succeeds and `git ls-files --error-unmatch .env` fails because the secret file is not tracked.
- `git check-ignore .env.local` succeeds and `.env.local` is not tracked.
- After obtaining the backend image ID from `docker compose images backend`, `docker image history <IMAGE_ID> --no-trunc` contains no real database, JWT, or other secret value.
- The README contains all five future cookie/security boundary terms.

- [ ] **Step 6: Run the localhost-only smoke test**

Start the stack and open `http://localhost:3000` on the same host. Confirm the published ports are bound to `127.0.0.1` and do not accept connections through the host LAN IP.

Expected: the Next.js starter page loads locally. No inbound firewall rules are needed; PostgreSQL and Redis remain private to Docker.

- [ ] **Step 7: Commit the runnable foundation**

~~~powershell
git add README.md docker-compose.yml
git commit -m "docs: document localhost-only stack startup"
~~~

## Phase 0 completion checklist

- [ ] `docker compose config` succeeds with a copied `.env`.
- [ ] Frontend and backend images build from a clean checkout.
- [ ] PostgreSQL and Redis report healthy status.
- [ ] Prisma migrations run during backend startup.
- [ ] `GET /health` returns the documented response.
- [ ] CORS allows exactly the configured frontend origin with credentials and rejects an untrusted origin.
- [ ] Existing JWT consumers use one `JWT_SECRET` variable, with no secret value in errors or image history.
- [ ] Frontend and backend are reachable through localhost on the host computer only.
- [ ] PostgreSQL and Redis are not published to host ports.
- [ ] Runtime containers use `NODE_ENV=production` and the non-root `node` user.
- [ ] Root README documents local-only startup.
- [ ] All Phase 0 commits are present and the working tree is clean.

