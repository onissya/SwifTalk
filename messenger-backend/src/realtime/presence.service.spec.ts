import { PresenceService } from './presence.service';
import { PrismaService } from '../prisma.service';
import { RedisService } from '../redis/redis.service';
import { RealtimeService } from './realtime.service';

describe('PresenceService', () => {
  const evalCommand = jest.fn();
  const get = jest.fn();
  const mGet = jest.fn();
  const scan = jest.fn();
  const client = { eval: evalCommand, get, mGet, scan };
  type MockRedisClient = typeof client;
  const run = jest.fn((operation: (redis: MockRedisClient) => unknown) =>
    Promise.resolve(operation(client)),
  );
  const updateMany = jest.fn();
  const findUnique = jest.fn();
  const emitUserOnline = jest.fn();
  const emitUserOffline = jest.fn();
  const findParticipants = jest.fn();
  const redis = { run } as unknown as RedisService;
  const prisma = {
    user: { updateMany, findUnique },
    chatParticipants: { findMany: findParticipants },
  } as unknown as PrismaService;
  const realtime = {
    emitUserOnline,
    emitUserOffline,
  } as unknown as RealtimeService;
  let service: PresenceService;

  beforeEach(() => {
    jest.clearAllMocks();
    run.mockImplementation((operation) => Promise.resolve(operation(client)));
    evalCommand.mockResolvedValue([]);
    get.mockResolvedValue(null);
    updateMany.mockResolvedValue({ count: 1 });
    findUnique.mockResolvedValue({ lastSeenAt: new Date(1_700_000_000_000) });
    findParticipants.mockResolvedValue([]);
    service = new PresenceService(redis, prisma, realtime);
  });

  it('emits online only when Redis reports the first connection transition', async () => {
    evalCommand.mockResolvedValueOnce(['online']).mockResolvedValueOnce([]);

    await service.registerConnection(7, 'socket-a');
    await service.registerConnection(7, 'socket-b');

    expect(emitUserOnline).toHaveBeenCalledTimes(1);
    expect(emitUserOnline).toHaveBeenCalledWith(7, []);
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('keeps one user online when one of several connections closes', async () => {
    evalCommand.mockResolvedValueOnce([]);

    await service.unregisterConnection(7, 'socket-a');

    expect(updateMany).not.toHaveBeenCalled();
    expect(emitUserOffline).not.toHaveBeenCalled();
  });

  it('limits online events to peers who share a chat with the user', async () => {
    evalCommand.mockResolvedValueOnce(['online']);
    findParticipants
      .mockResolvedValueOnce([{ chatId: 12 }, { chatId: 12 }])
      .mockResolvedValueOnce([{ userId: 8 }, { userId: 9 }]);

    await service.registerConnection(7, 'socket-a');

    expect(findParticipants).toHaveBeenNthCalledWith(1, {
      where: { userId: 7 },
      select: { chatId: true },
    });
    expect(findParticipants).toHaveBeenNthCalledWith(2, {
      where: { chatId: { in: [12] }, userId: { not: 7 } },
      select: { userId: true },
      distinct: ['userId'],
    });
    expect(emitUserOnline).toHaveBeenCalledWith(7, [8, 9]);
  });

  it('persists and emits the last-seen value on the final disconnect', async () => {
    const timestamp = 1_700_000_000_000;
    evalCommand
      .mockResolvedValueOnce([`offline|${timestamp}`])
      .mockResolvedValueOnce(1);
    get.mockResolvedValueOnce(String(timestamp));

    await service.unregisterConnection(7, 'socket-a');

    expect(updateMany).toHaveBeenCalledWith({
      where: {
        id: 7,
        OR: [{ lastSeenAt: null }, { lastSeenAt: { lt: new Date(timestamp) } }],
      },
      data: { lastSeenAt: new Date(timestamp) },
    });
    expect(emitUserOffline).toHaveBeenCalledWith(
      7,
      new Date(1_700_000_000_000).toISOString(),
      [],
    );
  });

  it('does not emit offline before PostgreSQL accepts lastSeenAt', async () => {
    evalCommand.mockResolvedValueOnce(['offline|1700000000000']);
    get.mockResolvedValueOnce('1700000000000');
    updateMany.mockRejectedValueOnce(new Error('database unavailable'));

    await service.unregisterConnection(7, 'socket-a');

    expect(emitUserOffline).not.toHaveBeenCalled();
    expect(evalCommand).toHaveBeenCalledTimes(1);
  });

  it('refreshes a heartbeat without a PostgreSQL write', async () => {
    await service.heartbeat(7, 'socket-a');

    expect(evalCommand).toHaveBeenCalledTimes(1);
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('batches statuses for unique users and treats pending persistence as unknown', async () => {
    mGet.mockResolvedValueOnce(['1', null, null, '1700000000000']);
    const lastSeenAt = new Date(1_700_000_000_000);

    const result = await service.getStatuses([
      { id: 7, lastSeenAt: null },
      { id: 8, lastSeenAt },
      { id: 7, lastSeenAt: null },
    ]);

    expect(mGet).toHaveBeenCalledWith([
      'swifttalk:presence:user:7:lease',
      'swifttalk:presence:user:7:pending-offline',
      'swifttalk:presence:user:8:lease',
      'swifttalk:presence:user:8:pending-offline',
    ]);
    expect(result).toEqual(
      new Map([
        [7, { status: 'online', lastSeenAt: null }],
        [8, { status: 'unknown', lastSeenAt }],
      ]),
    );
  });

  it('returns unknown snapshots when Redis status reads fail', async () => {
    run.mockRejectedValueOnce(new Error('redis unavailable'));
    const lastSeenAt = new Date(1_700_000_000_000);

    await expect(service.getStatuses([{ id: 7, lastSeenAt }])).resolves.toEqual(
      new Map([[7, { status: 'unknown', lastSeenAt }]]),
    );
  });

  it('scans for expired connection and pending keys without a KEYS command', async () => {
    scan
      .mockResolvedValueOnce({ cursor: '0', keys: [] })
      .mockResolvedValueOnce({ cursor: '0', keys: [] });

    await service.sweepExpiredConnections();

    expect(scan).toHaveBeenCalledTimes(2);
    expect(scan).toHaveBeenNthCalledWith(
      1,
      '0',
      expect.objectContaining({
        MATCH: 'swifttalk:presence:user:*:connections',
      }),
    );
    expect(scan).toHaveBeenNthCalledWith(
      2,
      '0',
      expect.objectContaining({
        MATCH: 'swifttalk:presence:user:*:pending-offline',
      }),
    );
  });
});
