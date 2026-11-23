import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { RedisService } from '../redis/redis.service';

export interface ReadinessResult {
  status: 'ok' | 'error';
  dependencies: { postgres: 'ok' | 'error'; redis: 'ok' | 'error' };
}

@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  private async withTimeout<T>(operation: Promise<T>): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        operation,
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('PostgreSQL readiness check timed out')),
            2_000,
          );
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async checkReadiness(): Promise<ReadinessResult> {
    const [postgres, redis] = await Promise.all([
      this.withTimeout(this.prisma.$queryRaw`SELECT 1`).then(
        () => 'ok' as const,
        () => 'error' as const,
      ),
      this.redis.ping().then(
        () => 'ok' as const,
        () => 'error' as const,
      ),
    ]);
    return {
      status: postgres === 'ok' && redis === 'ok' ? 'ok' : 'error',
      dependencies: { postgres, redis },
    };
  }
}
