jest.mock('redis', () => ({ createClient: jest.fn() }));

import { createClient } from 'redis';
import { ConfigService } from '@nestjs/config';
import { RedisService } from './redis.service';

describe('RedisService', () => {
  const client = {
    isOpen: false,
    connect: jest.fn(),
    ping: jest.fn(),
    destroy: jest.fn(),
    on: jest.fn(),
  };
  let service: RedisService;

  beforeEach(() => {
    jest.clearAllMocks();
    client.isOpen = false;
    (createClient as jest.Mock).mockReturnValue(client);
    service = new RedisService({
      getOrThrow: () => 'redis://localhost:6379',
    } as unknown as ConfigService);
  });

  it('connects lazily and resolves only after PONG', async () => {
    client.connect.mockImplementation(() => {
      client.isOpen = true;
      return Promise.resolve();
    });
    client.ping.mockResolvedValue('PONG');
    await expect(service.ping()).resolves.toBeUndefined();
    expect(client.ping).toHaveBeenCalledTimes(1);
  });

  it('rejects unexpected Redis ping responses', async () => {
    client.connect.mockImplementation(() => {
      client.isOpen = true;
      return Promise.resolve();
    });
    client.ping.mockResolvedValue('NOPE');
    await expect(service.ping()).rejects.toThrow('Redis ping failed');
  });

  it('reports failed connections and can recover on a later check', async () => {
    client.connect
      .mockRejectedValueOnce(new Error('unavailable'))
      .mockImplementationOnce(() => {
        client.isOpen = true;
        return Promise.resolve();
      });
    client.ping.mockResolvedValue('PONG');
    await expect(service.ping()).rejects.toThrow();
    await expect(service.ping()).resolves.toBeUndefined();
  });

  it('closes an open connection at module shutdown', () => {
    client.isOpen = true;
    service.onModuleDestroy();
    expect(client.destroy).toHaveBeenCalledTimes(1);
  });
});
