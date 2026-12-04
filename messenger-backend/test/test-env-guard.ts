const localDatabaseHosts = new Set(['postgres', 'localhost', '127.0.0.1']);
const localRedisHosts = new Set(['redis', 'localhost', '127.0.0.1']);

export function assertDedicatedTestDatabaseUrl(
  value: string,
  variableName: string,
): void {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${variableName} must be a local PostgreSQL URL.`);
  }
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    url.pathname !== '/swiftalk_phase5_test' ||
    !localDatabaseHosts.has(url.hostname) ||
    (url.port && url.port !== '5432')
  ) {
    throw new Error(
      `${variableName} must target the local swiftalk_phase5_test database.`,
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
