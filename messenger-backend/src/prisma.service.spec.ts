import { ConfigService } from '@nestjs/config';
import { PrismaService } from './prisma.service';

describe('PrismaService', () => {
  it('propagates PostgreSQL connection failures during startup', async () => {
    const service = new PrismaService({
      getOrThrow: () => 'postgresql://test:test@localhost:5432/test',
    } as unknown as ConfigService);
    const failure = new Error('connection refused');
    jest.spyOn(service, '$connect').mockRejectedValue(failure);

    await expect(service.onModuleInit()).rejects.toBe(failure);
    await service.onModuleDestroy();
  });
});
