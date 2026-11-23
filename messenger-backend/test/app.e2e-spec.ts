import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { configureApp } from './../src/configure-app';
import { PrismaService } from './../src/prisma.service';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';
    process.env.REDIS_URL = 'redis://localhost:6379';
    process.env.FRONTEND_ORIGIN = 'http://localhost:3000';
    process.env.JWT_SECRET = 'test-secret';
    process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';
    process.env.REDIS_URL = 'redis://localhost:6379';

    const { AppModule } = await import('../src/app.module');

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app, 'http://localhost:3000');
    await app.init();
  });

  afterEach(async () => {
    await app?.close();
  });

  it('/health (GET)', () => {
    return request(app.getHttpServer())
      .get('/health')
      .expect(200)
      .expect({ status: 'ok', service: 'messenger-backend' });
  });

  it('allows the configured frontend origin', () => {
    return request(app.getHttpServer())
      .get('/health')
      .set('Origin', 'http://localhost:3000')
      .expect('access-control-allow-origin', 'http://localhost:3000')
      .expect('access-control-allow-credentials', 'true');
  });

  it('does not grant credentialed CORS to an untrusted origin', async () => {
    const response = await request(app.getHttpServer())
      .get('/health')
      .set('Origin', 'http://evil.example');

    expect(response.headers['access-control-allow-origin']).toBeUndefined();
    expect(
      response.headers['access-control-allow-credentials'],
    ).toBeUndefined();
  });

  it('returns the shared error shape for validation failures', async () => {
    const response = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        email: 'test@example.com',
        username: 'tester',
        password: 'secretpass',
        admin: true,
      })
      .expect(400);
    const body = response.body as Record<string, unknown>;
    expect(body).toMatchObject({
      statusCode: 400,
      code: 'BAD_REQUEST',
      path: '/auth/register',
    });
    expect(Array.isArray(body.message)).toBe(true);
    expect(typeof body.timestamp).toBe('string');
  });

  it('formats not-found errors and leaves health success bodies unchanged', async () => {
    const response = await request(app.getHttpServer())
      .get('/not-a-route?token=secret')
      .expect(404);
    expect(response.body).toEqual(
      expect.objectContaining({
        statusCode: 404,
        code: 'NOT_FOUND',
        path: '/not-a-route',
      }),
    );
    return request(app.getHttpServer())
      .get('/health')
      .expect(200)
      .expect({ status: 'ok', service: 'messenger-backend' });
  });
});
