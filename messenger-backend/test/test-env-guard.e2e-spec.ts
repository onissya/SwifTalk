import {
  assertDedicatedPhase6DatabaseUrl,
  assertDedicatedPhase6RedisUrl,
  assertDedicatedPhase7DatabaseUrl,
  assertDedicatedPhase7RedisUrl,
  assertDedicatedTestDatabaseUrl,
  assertDedicatedTestRedisUrl,
} from './test-env-guard';

describe('isolated E2E environment guards', () => {
  it('accepts only the local dedicated database and Redis URLs', () => {
    expect(() =>
      assertDedicatedTestDatabaseUrl(
        'postgresql://test:secret@postgres:5432/swiftalk_phase5_test?schema=public',
        'PHASE5_TEST_DATABASE_URL',
      ),
    ).not.toThrow();
    expect(() =>
      assertDedicatedTestRedisUrl('redis://redis:6379/1', 'REDIS_URL'),
    ).not.toThrow();
  });

  it('rejects a remote host even when the database name matches', () => {
    expect(() =>
      assertDedicatedTestDatabaseUrl(
        'postgresql://test:secret@db.example.test:5432/swiftalk_phase5_test',
        'PHASE5_TEST_DATABASE_URL',
      ),
    ).toThrow('must target the local swiftalk_phase5_test database');
    expect(() =>
      assertDedicatedTestRedisUrl(
        'redis://cache.example.test:6379/1',
        'REDIS_URL',
      ),
    ).toThrow('must target local Redis logical database 1');
  });

  it('rejects the demo database and Redis logical database zero', () => {
    expect(() =>
      assertDedicatedTestDatabaseUrl(
        'postgresql://test:secret@localhost:5432/swiftalk',
        'PHASE5_TEST_DATABASE_URL',
      ),
    ).toThrow();
    expect(() =>
      assertDedicatedTestRedisUrl('redis://localhost:6379/0', 'REDIS_URL'),
    ).toThrow();
  });

  it('accepts only the phase 6 database and Redis logical database 2', () => {
    expect(() =>
      assertDedicatedPhase6DatabaseUrl(
        'postgresql://test:secret@postgres:5432/swiftalk_phase6_test?schema=public',
      ),
    ).not.toThrow();
    expect(() =>
      assertDedicatedPhase6RedisUrl('redis://redis:6379/2'),
    ).not.toThrow();
    expect(() =>
      assertDedicatedPhase6DatabaseUrl(
        'postgresql://test:secret@postgres:5432/swiftalk_phase5_test?schema=public',
      ),
    ).toThrow();
    expect(() =>
      assertDedicatedPhase6RedisUrl('redis://redis:6379/1'),
    ).toThrow();
  });

  it('accepts only the phase 7 database and Redis logical database 3', () => {
    expect(() =>
      assertDedicatedPhase7DatabaseUrl(
        'postgresql://test:secret@postgres:5432/swiftalk_phase7_test?schema=public',
      ),
    ).not.toThrow();
    expect(() =>
      assertDedicatedPhase7RedisUrl('redis://redis:6379/3'),
    ).not.toThrow();
    expect(() =>
      assertDedicatedPhase7DatabaseUrl(
        'postgresql://test:secret@postgres:5432/swiftalk?schema=public',
      ),
    ).toThrow();
    expect(() =>
      assertDedicatedPhase7RedisUrl('redis://redis:6379/0'),
    ).toThrow();
  });
});
