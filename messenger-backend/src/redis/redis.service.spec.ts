jest.mock('redis', () => ({ createClient: jest.fn() }));

import { createClient } from 'redis';
import { ConfigService } from '@nestjs/config';
import { RedisService } from './redis.service';

describe('RedisService', () => {
  const client = {
    isOpen: false,
    connect: jest.fn(),
    ping: jest.fn(),
    get: jest.fn(),
    eval: jest.fn(),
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

  it('connects lazily before a command and reuses the single client', async () => {
    client.connect.mockImplementation(() => {
      client.isOpen = true;
      return Promise.resolve();
    });
    const result = await service.run((redis) => redis.get('key'));
    expect(result).toBeUndefined();
    expect(createClient).toHaveBeenCalledTimes(1);
    expect(client.connect).toHaveBeenCalledTimes(1);
    expect(client.get).toHaveBeenCalledWith('key');
  });

  it('times out slow Redis commands', async () => {
    jest.useFakeTimers();
    client.connect.mockImplementation(() => {
      client.isOpen = true;
      return Promise.resolve();
    });
    client.get.mockReturnValue(new Promise(() => undefined));
    const pending = service.run((redis) => redis.get('slow'));
    const assertion = expect(pending).rejects.toThrow(
      'Redis operation timed out',
    );
    await jest.advanceTimersByTimeAsync(2_000);
    await assertion;
    jest.useRealTimers();
  });

  it('ping uses the shared connection helper', async () => {
    const run = jest.spyOn(service, 'run').mockResolvedValue('PONG');
    await service.ping();
    expect(run).toHaveBeenCalledTimes(1);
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
