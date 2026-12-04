export interface EnvConfig {
  DATABASE_URL: string;
  JWT_SECRET: string;
  CSRF_SECRET: string;
  AUTH_COOKIE_SECURE: boolean;
  REDIS_URL: string;
  FRONTEND_ORIGIN: string;
  HOST: string;
  PORT: number;
}

function requiredString(config: Record<string, unknown>, key: string): string {
  const value = config[key];
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`Invalid environment configuration: ${key}`);
  }
  return value.trim();
}

export function validateEnv(config: Record<string, unknown>): EnvConfig {
  const databaseUrl = requiredString(config, 'DATABASE_URL');
  const jwtSecret = requiredString(config, 'JWT_SECRET');
  const csrfSecret = requiredString(config, 'CSRF_SECRET');
  for (const [key, secret] of [
    ['JWT_SECRET', jwtSecret],
    ['CSRF_SECRET', csrfSecret],
  ] as const) {
    const decoded = Buffer.from(secret, 'base64url');
    if (
      secret.startsWith('replace-') ||
      !/^[A-Za-z0-9_-]+$/.test(secret) ||
      decoded.length < 32
    ) {
      throw new Error(`Invalid environment configuration: ${key}`);
    }
  }
  if (jwtSecret === csrfSecret) {
    throw new Error('Invalid environment configuration: CSRF_SECRET');
  }
  const rawCookieSecure = requiredString(config, 'AUTH_COOKIE_SECURE');
  if (rawCookieSecure !== 'true' && rawCookieSecure !== 'false') {
    throw new Error('Invalid environment configuration: AUTH_COOKIE_SECURE');
  }
  const redisUrl = requiredString(config, 'REDIS_URL');
  const rawOrigin = requiredString(config, 'FRONTEND_ORIGIN');

  let database: URL;
  let redis: URL;
  let origin: URL;
  try {
    database = new URL(databaseUrl);
  } catch {
    throw new Error('Invalid environment configuration: DATABASE_URL');
  }
  if (
    !['postgres:', 'postgresql:'].includes(database.protocol) ||
    !database.hostname ||
    database.pathname.length < 2
  ) {
    throw new Error('Invalid environment configuration: DATABASE_URL');
  }
  try {
    redis = new URL(redisUrl);
  } catch {
    throw new Error('Invalid environment configuration: REDIS_URL');
  }
  if (!['redis:', 'rediss:'].includes(redis.protocol) || !redis.hostname) {
    throw new Error('Invalid environment configuration: REDIS_URL');
  }
  try {
    origin = new URL(rawOrigin);
  } catch {
    throw new Error('Invalid environment configuration: FRONTEND_ORIGIN');
  }
  if (
    !['http:', 'https:'].includes(origin.protocol) ||
    origin.username ||
    origin.password ||
    origin.pathname !== '/' ||
    origin.search ||
    origin.hash
  ) {
    throw new Error('Invalid environment configuration: FRONTEND_ORIGIN');
  }

  const rawPort = config.PORT ?? '4000';
  const port = typeof rawPort === 'number' ? rawPort : Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Invalid environment configuration: PORT');
  }
  const hostValue = config.HOST ?? '0.0.0.0';
  if (typeof hostValue !== 'string' || !hostValue.trim()) {
    throw new Error('Invalid environment configuration: HOST');
  }

  return {
    DATABASE_URL: databaseUrl,
    JWT_SECRET: jwtSecret,
    CSRF_SECRET: csrfSecret,
    AUTH_COOKIE_SECURE: rawCookieSecure === 'true',
    REDIS_URL: redisUrl,
    FRONTEND_ORIGIN: origin.origin,
    HOST: hostValue.trim(),
    PORT: port,
  };
}
