import { validateEnv } from './env.validation';

const valid = {
  DATABASE_URL: 'postgresql://test:secret@localhost:5432/test',
  JWT_SECRET: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  CSRF_SECRET: 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
  AUTH_COOKIE_SECURE: 'false',
  REDIS_URL: 'redis://localhost:6379',
  FRONTEND_ORIGIN: 'http://localhost:3000',
};

describe('validateEnv', () => {
  it.each([
    'DATABASE_URL',
    'JWT_SECRET',
    'CSRF_SECRET',
    'AUTH_COOKIE_SECURE',
    'REDIS_URL',
    'FRONTEND_ORIGIN',
  ])('rejects missing %s', (key) => {
    const config = { ...valid } as Record<string, unknown>;
    delete config[key];
    expect(() => validateEnv(config)).toThrow(key);
  });

  it.each([
    ['DATABASE_URL', 'not-a-url'],
    ['REDIS_URL', 'http://redis.example'],
    ['FRONTEND_ORIGIN', 'http://localhost:3000/path'],
    ['AUTH_COOKIE_SECURE', 'yes'],
    ['JWT_SECRET', 'weak'],
    ['CSRF_SECRET', 'replace-me'],
    ['PORT', '65536'],
    ['PORT', '0'],
  ])('rejects invalid %s without echoing the supplied value', (key, value) => {
    expect(() => validateEnv({ ...valid, [key]: value })).toThrow(key);
    try {
      validateEnv({ ...valid, [key]: value });
    } catch (error) {
      expect((error as Error).message).not.toContain(value);
    }
  });

  it('normalizes origin and applies local host/port defaults', () => {
    expect(
      validateEnv({ ...valid, FRONTEND_ORIGIN: 'http://localhost:3000/' }),
    ).toMatchObject({
      FRONTEND_ORIGIN: 'http://localhost:3000',
      HOST: '0.0.0.0',
      PORT: 4000,
      AUTH_COOKIE_SECURE: false,
    });
  });
});
