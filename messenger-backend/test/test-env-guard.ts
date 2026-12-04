const localDatabaseHosts = new Set(['postgres', 'localhost', '127.0.0.1']);
const localRedisHosts = new Set(['redis', 'localhost', '127.0.0.1']);

export function assertDedicatedTestDatabaseUrl(
  value: string,
  variableName: string,
): void {
  assertLocalDatabaseUrl(value, variableName, 'swiftalk_phase5_test');
}

function assertLocalDatabaseUrl(
  value: string,
  variableName: string,
  databaseName: string,
): void {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${variableName} must be a local PostgreSQL URL.`);
  }
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    url.pathname !== `/${databaseName}` ||
    !localDatabaseHosts.has(url.hostname) ||
    (url.port && url.port !== '5432')
  ) {
    throw new Error(
      `${variableName} must target the local ${databaseName} database.`,
    );
  }
}

export function assertDedicatedTestRedisUrl(
  value: string,
  variableName: string,
): void {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${variableName} must be a local Redis URL.`);
  }
  if (
    !['redis:', 'rediss:'].includes(url.protocol) ||
    url.pathname !== '/1' ||
    !localRedisHosts.has(url.hostname) ||
    (url.port && url.port !== '6379')
  ) {
    throw new Error(
      `${variableName} must target local Redis logical database 1.`,
    );
  }
}

export function assertDedicatedPhase6DatabaseUrl(value: string): void {
  assertLocalDatabaseUrl(
    value,
    'PHASE6_TEST_DATABASE_URL',
    'swiftalk_phase6_test',
  );
}

export function assertDedicatedPhase6RedisUrl(value: string): void {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('REDIS_URL must be a local Redis URL.');
  }
  if (
    !['redis:', 'rediss:'].includes(url.protocol) ||
    url.pathname !== '/2' ||
    !localRedisHosts.has(url.hostname) ||
    (url.port && url.port !== '6379')
  ) {
    throw new Error('REDIS_URL must target local Redis logical database 2.');
  }
}

export function assertDedicatedPhase7DatabaseUrl(value: string): void {
  assertLocalDatabaseUrl(
    value,
    'PHASE7_TEST_DATABASE_URL',
    'swiftalk_phase7_test',
  );
}

export function assertDedicatedPhase7RedisUrl(value: string): void {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('PHASE7_TEST_REDIS_URL must be a local Redis URL.');
  }
  if (
    !['redis:', 'rediss:'].includes(url.protocol) ||
    url.pathname !== '/3' ||
    !localRedisHosts.has(url.hostname) ||
    (url.port && url.port !== '6379')
  ) {
    throw new Error(
      'PHASE7_TEST_REDIS_URL must target local Redis logical database 3.',
    );
  }
}
