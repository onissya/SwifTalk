import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { configureApp } from '../src/configure-app';
import { CsrfService } from '../src/common/csrf/csrf.service';
import { PrismaService } from '../src/prisma.service';
import { assertDedicatedTestDatabaseUrl } from './test-env-guard';

const phaseTestUrl = process.env.PHASE2_TEST_DATABASE_URL;
if (phaseTestUrl) {
  assertDedicatedTestDatabaseUrl(phaseTestUrl, 'PHASE2_TEST_DATABASE_URL');
  process.env.DATABASE_URL = phaseTestUrl;
}
const guardedDescribe = phaseTestUrl ? describe : describe.skip;

guardedDescribe('Phase 2 auth and users (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const suffix = Date.now().toString();
  const first = {
    username: `first${suffix}`,
    email: `first${suffix}@example.test`,
    password: 'phase2-demo-password',
  };
  const second = {
    username: `second${suffix}`,
    email: `second${suffix}@example.test`,
    password: 'phase2-demo-password',
  };

  beforeAll(async () => {
    const { AppModule } = await import('../src/app.module');
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    prisma = app.get(PrismaService);
    const csrf = app.get(CsrfService);
    configureApp(app, process.env.FRONTEND_ORIGIN!, csrf.protection);
    await app.init();
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: { username: { in: [first.username, second.username] } },
    });
    await app?.close();
  });

  it('registers, logs in with an HttpOnly cookie, searches users, updates self and logs out', async () => {
    const alice = request.agent(app.getHttpServer());
    const bob = request.agent(app.getHttpServer());
    const registerToken = (await alice.get('/auth/csrf').expect(200)).body as {
      csrfToken: string;
    };
    const registered = await alice
      .post('/auth/register')
      .set('X-CSRF-Token', registerToken.csrfToken)
      .send(first)
      .expect(201);
    expect(registered.body).toMatchObject({
      username: first.username,
      name: null,
    });
    expect(JSON.stringify(registered.body)).not.toMatch(
      /password|email|token/i,
    );

    const loginToken = (await alice.get('/auth/csrf').expect(200)).body as {
      csrfToken: string;
    };
    const login = await alice
      .post('/auth/login')
      .set('X-CSRF-Token', loginToken.csrfToken)
      .send({ username: first.username, password: first.password })
      .expect(200);
    expect(String(login.headers['set-cookie'])).toMatch(/HttpOnly/i);
    expect(String(login.headers['set-cookie'])).toMatch(/SameSite=Lax/i);
    expect(JSON.stringify(login.body)).not.toMatch(/password|token/i);
    const currentUser = await alice.get('/auth/me').expect(200);
    expect(currentUser.headers['cache-control']).toBe('no-store');
    expect((currentUser.body as { email: string }).email).toBe(first.email);

    const bobToken = (await bob.get('/auth/csrf').expect(200)).body as {
      csrfToken: string;
    };
    await bob
      .post('/auth/register')
      .set('X-CSRF-Token', bobToken.csrfToken)
      .send(second)
      .expect(201);
    const resultsResponse = await alice
      .get(`/users/search?q=%40${second.username}`)
      .expect(200);
    const results = resultsResponse.body as Array<Record<string, unknown>>;
    expect(results).toEqual([
      expect.objectContaining({ username: second.username }),
    ]);
    expect(results[0]).not.toHaveProperty('email');
    const profile = await alice.get(`/users/${second.username}`).expect(200);
    expect(profile.body).not.toHaveProperty('email');

    const patchToken = (await alice.get('/auth/csrf').expect(200)).body as {
      csrfToken: string;
    };
    const updated = await alice
      .patch('/users/me')
      .set('X-CSRF-Token', patchToken.csrfToken)
      .send({ name: 'Alice', theme: 'DARK', notificationsEnabled: false })
      .expect(200);
    expect(updated.body).toMatchObject({
      username: first.username,
      name: 'Alice',
      theme: 'DARK',
      notificationsEnabled: false,
    });

    const invalidPatchToken = (await alice.get('/auth/csrf').expect(200))
      .body as { csrfToken: string };
    await alice
      .patch('/users/me')
      .set('X-CSRF-Token', invalidPatchToken.csrfToken)
      .send({ userId: 9999 })
      .expect(400);
    const clearNameToken = (await alice.get('/auth/csrf').expect(200)).body as {
      csrfToken: string;
    };
    const cleared = await alice
      .patch('/users/me')
      .set('X-CSRF-Token', clearNameToken.csrfToken)
      .send({ name: null })
      .expect(200);
    expect((cleared.body as { name: string | null }).name).toBeNull();

    const logoutToken = (await alice.get('/auth/csrf').expect(200)).body as {
      csrfToken: string;
    };
    await alice
      .post('/auth/logout')
      .set('X-CSRF-Token', logoutToken.csrfToken)
      .expect(204);
    await alice.get('/auth/me').expect(401);
  });

  it('rejects missing CSRF tokens and keeps invalid credential errors generic', async () => {
    const missingToken = await request(app.getHttpServer())
      .post('/auth/register')
      .send(first)
      .expect(403);
    expect(missingToken.body).toMatchObject({
      statusCode: 403,
      code: 'FORBIDDEN',
      path: '/auth/register',
    });
    const agent = request.agent(app.getHttpServer());
    const token = (
      (await agent.get('/auth/csrf').expect(200)).body as { csrfToken: string }
    ).csrfToken;
    const bad = await agent
      .post('/auth/login')
      .set('X-CSRF-Token', token)
      .send({ username: first.username, password: 'incorrect-password' })
      .expect(401);
    const errorBody = bad.body as { code: string; message: string };
    expect(errorBody.code).toBe('UNAUTHORIZED');
    expect(errorBody.message).not.toMatch(/username|password|user/i);
  });
});
