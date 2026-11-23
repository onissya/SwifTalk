import { HealthService } from './health.service';
import { PrismaService } from '../prisma.service';
import { RedisService } from '../redis/redis.service';

describe('HealthService', () => {
  it('checks PostgreSQL and Redis independently and returns safe statuses', async () => {
    const prisma = {
      $queryRaw: jest.fn().mockRejectedValue(new Error('db secret')),
    };
    const redis = { ping: jest.fn().mockResolvedValue(undefined) };
    const service = new HealthService(
      prisma as unknown as PrismaService,
      redis as unknown as RedisService,
    );
    await expect(service.checkReadiness()).resolves.toEqual({
      status: 'error',
      dependencies: { postgres: 'error', redis: 'ok' },
    });
    expect(redis.ping).toHaveBeenCalled();
  });

  it('reports Redis failure while keeping the PostgreSQL check independent', async () => {
    const prisma = { $queryRaw: jest.fn().mockResolvedValue([{ result: 1 }]) };
    const redis = {
      ping: jest.fn().mockRejectedValue(new Error('redis secret')),
    };
    const service = new HealthService(
      prisma as unknown as PrismaService,
      redis as unknown as RedisService,
    );
    await expect(service.checkReadiness()).resolves.toEqual({
      status: 'error',
      dependencies: { postgres: 'ok', redis: 'error' },
    });
    expect(prisma.$queryRaw).toHaveBeenCalled();
  });

  it('bounds a stalled PostgreSQL readiness query', async () => {
    jest.useFakeTimers();
    try {
      const prisma = {
        $queryRaw: jest.fn().mockReturnValue(new Promise(() => undefined)),
      };
      const redis = { ping: jest.fn().mockResolvedValue(undefined) };
      const service = new HealthService(
        prisma as unknown as PrismaService,
        redis as unknown as RedisService,
      );
      const result = service.checkReadiness();
      await jest.advanceTimersByTimeAsync(2_000);
      await expect(result).resolves.toEqual({
        status: 'error',
        dependencies: { postgres: 'error', redis: 'ok' },
      });
    } finally {
      jest.useRealTimers();
    }
  });
});
