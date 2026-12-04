import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { RedisService } from '../redis/redis.service';
import {
  PRESENCE_SWEEP_INTERVAL_MS,
  PRESENCE_TTL_MS,
} from './presence.constants';
import { RealtimeService } from './realtime.service';

export type PresenceSnapshot = {
  status: 'online' | 'offline' | 'unknown';
  lastSeenAt: Date | null;
};

type PresenceTransition =
  | { type: 'online' }
  | { type: 'offline'; timestamp: number };

const REGISTER_SCRIPT = `
local now = tonumber(ARGV[1])
local cutoff = tonumber(ARGV[2])
local ttl = tonumber(ARGV[3])
local socketId = ARGV[4]
local oldLease = redis.call('EXISTS', KEYS[2])
local pendingBefore = redis.call('GET', KEYS[3])
local expired = redis.call('ZRANGEBYSCORE', KEYS[1], '-inf', cutoff, 'WITHSCORES')
local latestExpired = 0
for i = 1, #expired, 2 do
  latestExpired = math.max(latestExpired, tonumber(expired[i + 1]))
end
if #expired > 0 then redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', cutoff) end
local events = {}
if redis.call('ZCARD', KEYS[1]) == 0 and (oldLease == 1 or #expired > 0) then
  local offlineAt = oldLease == 1 and now or latestExpired
  local currentPending = tonumber(redis.call('GET', KEYS[3]) or '0')
  offlineAt = math.max(offlineAt, currentPending)
  redis.call('SET', KEYS[3], tostring(offlineAt))
  redis.call('DEL', KEYS[2])
  if not pendingBefore then table.insert(events, 'offline|' .. tostring(offlineAt)) end
end
local hadLease = redis.call('EXISTS', KEYS[2])
redis.call('ZADD', KEYS[1], now, socketId)
redis.call('SET', KEYS[2], '1', 'PX', ttl)
if hadLease == 0 then table.insert(events, 'online') end
return events
`;

const UNREGISTER_SCRIPT = `
local now = tonumber(ARGV[1])
local cutoff = tonumber(ARGV[2])
local ttl = tonumber(ARGV[3])
local socketId = ARGV[4]
local oldLease = redis.call('EXISTS', KEYS[2])
local pendingBefore = redis.call('GET', KEYS[3])
local score = redis.call('ZSCORE', KEYS[1], socketId)
local expired = redis.call('ZRANGEBYSCORE', KEYS[1], '-inf', cutoff, 'WITHSCORES')
local latestExpired = 0
for i = 1, #expired, 2 do
  latestExpired = math.max(latestExpired, tonumber(expired[i + 1]))
end
if #expired > 0 then redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', cutoff) end
if score then redis.call('ZREM', KEYS[1], socketId) end
local count = redis.call('ZCARD', KEYS[1])
if count > 0 then
  redis.call('SET', KEYS[2], '1', 'PX', ttl)
  return {}
end
if oldLease == 1 or score then
  local currentPending = tonumber(redis.call('GET', KEYS[3]) or '0')
  local offlineAt = math.max(now, currentPending)
  redis.call('SET', KEYS[3], tostring(offlineAt))
  redis.call('DEL', KEYS[2])
  if not pendingBefore then return {'offline|' .. tostring(offlineAt)} end
elseif #expired > 0 and not pendingBefore then
  redis.call('SET', KEYS[3], tostring(latestExpired))
  redis.call('DEL', KEYS[2])
  return {'offline|' .. tostring(latestExpired)}
end
redis.call('DEL', KEYS[2])
return {}
`;

const SWEEP_USER_SCRIPT = `
local cutoff = tonumber(ARGV[1])
local ttl = tonumber(ARGV[2])
local oldLease = redis.call('EXISTS', KEYS[2])
local pendingBefore = redis.call('GET', KEYS[3])
local expired = redis.call('ZRANGEBYSCORE', KEYS[1], '-inf', cutoff, 'WITHSCORES')
local latestExpired = 0
for i = 1, #expired, 2 do
  latestExpired = math.max(latestExpired, tonumber(expired[i + 1]))
end
if #expired > 0 then redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', cutoff) end
if redis.call('ZCARD', KEYS[1]) > 0 then
  redis.call('SET', KEYS[2], '1', 'PX', ttl)
  return {}
end
if oldLease == 1 or #expired > 0 then
  local offlineAt = latestExpired > 0 and latestExpired or tonumber(ARGV[3])
  local currentPending = tonumber(redis.call('GET', KEYS[3]) or '0')
  offlineAt = math.max(offlineAt, currentPending)
  redis.call('SET', KEYS[3], tostring(offlineAt))
  redis.call('DEL', KEYS[2])
  if not pendingBefore then return {'offline|' .. tostring(offlineAt)} end
end
return {}
`;

const CLEAR_PENDING_SCRIPT = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

@Injectable()
export class PresenceService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PresenceService.name);
  private sweepTimer?: NodeJS.Timeout;
  private sweeping = false;
  private readonly persistenceQueues = new Map<number, Promise<void>>();

  constructor(
    private readonly redis: RedisService,
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
  ) {}

  onModuleInit(): void {
    this.sweepTimer = setInterval(
      () => void this.sweepSafely(),
      PRESENCE_SWEEP_INTERVAL_MS,
    );
    this.sweepTimer.unref();
    void this.sweepSafely();
  }

  onModuleDestroy(): void {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
  }

  private keys(userId: number) {
    const prefix = `swifttalk:presence:user:${userId}`;
    return {
      connections: `${prefix}:connections`,
      lease: `${prefix}:lease`,
      pending: `${prefix}:pending-offline`,
    };
  }

  private async runScript(
    script: string,
    userId: number,
    args: string[],
  ): Promise<PresenceTransition[]> {
    const keys = this.keys(userId);
    const result = await this.redis.run((client) =>
      client.eval(script, {
        keys: [keys.connections, keys.lease, keys.pending],
        arguments: args,
      }),
    );
    if (!Array.isArray(result)) return [];
    const transitions: PresenceTransition[] = [];
    for (const item of result) {
      if (typeof item !== 'string') continue;
      if (item === 'online') {
        transitions.push({ type: 'online' });
        continue;
      }
      const [type, timestamp] = item.split('|');
      const parsed = Number(timestamp);
      if (type === 'offline' && Number.isFinite(parsed)) {
        transitions.push({ type: 'offline', timestamp: parsed });
      }
    }
    return transitions;
  }

  async registerConnection(userId: number, socketId: string): Promise<void> {
    const now = Date.now();
    const transitions = await this.runScript(REGISTER_SCRIPT, userId, [
      String(now),
      String(now - PRESENCE_TTL_MS),
      String(PRESENCE_TTL_MS),
      socketId,
    ]);
    await this.applyTransitions(userId, transitions);
  }

  async heartbeat(userId: number, socketId: string): Promise<void> {
    const now = Date.now();
    const transitions = await this.runScript(REGISTER_SCRIPT, userId, [
      String(now),
      String(now - PRESENCE_TTL_MS),
      String(PRESENCE_TTL_MS),
      socketId,
    ]);
    await this.applyTransitions(userId, transitions);
  }

  async unregisterConnection(userId: number, socketId: string): Promise<void> {
    const now = Date.now();
    const transitions = await this.runScript(UNREGISTER_SCRIPT, userId, [
      String(now),
      String(now - PRESENCE_TTL_MS),
      String(PRESENCE_TTL_MS),
      socketId,
    ]);
    await this.applyTransitions(userId, transitions);
  }

  async getStatuses(
    peers: Array<{ id: number; lastSeenAt: Date | null }>,
  ): Promise<Map<number, PresenceSnapshot>> {
    const unique = [...new Map(peers.map((peer) => [peer.id, peer])).values()];
    const fallback = () =>
      new Map(
        unique.map((peer) => [
          peer.id,
          { status: 'unknown' as const, lastSeenAt: peer.lastSeenAt },
        ]),
      );
    if (unique.length === 0) return new Map();
    try {
      const keyPairs = unique.map((peer) => this.keys(peer.id));
      const values = await this.redis.run((client) =>
        client.mGet(keyPairs.flatMap((keys) => [keys.lease, keys.pending])),
      );
      return new Map(
        unique.map((peer, index) => {
          const online = values[index * 2] !== null;
          const pending = values[index * 2 + 1] !== null;
          return [
            peer.id,
            {
              status: pending ? 'unknown' : online ? 'online' : 'offline',
              lastSeenAt: peer.lastSeenAt,
            },
          ];
        }),
      );
    } catch {
      return fallback();
    }
  }

  async sweepExpiredConnections(): Promise<void> {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      await this.scanUsers(
        'swifttalk:presence:user:*:connections',
        async (userId) => {
          const now = Date.now();
          const transitions = await this.runScript(SWEEP_USER_SCRIPT, userId, [
            String(now - PRESENCE_TTL_MS),
            String(PRESENCE_TTL_MS),
            String(now),
          ]);
          await this.applyTransitions(userId, transitions);
        },
      );
      await this.scanUsers(
        'swifttalk:presence:user:*:pending-offline',
        async (userId) => {
          await this.persistPendingOffline(userId);
        },
      );
    } finally {
      this.sweeping = false;
    }
  }

  private async scanUsers(
    pattern: string,
    visit: (userId: number) => Promise<void>,
  ): Promise<void> {
    let cursor = '0';
    do {
      const page = await this.redis.run((client) =>
        client.scan(cursor, { MATCH: pattern, COUNT: 100 }),
      );
      cursor = page.cursor;
      for (const key of page.keys) {
        const match = /^swifttalk:presence:user:(\d+):/.exec(key);
        const userId = match ? Number(match[1]) : NaN;
        if (Number.isSafeInteger(userId) && userId > 0) await visit(userId);
      }
    } while (cursor !== '0');
  }

  private async applyTransitions(
    userId: number,
    transitions: PresenceTransition[],
  ): Promise<void> {
    for (const transition of transitions) {
      if (transition.type === 'online') {
        const recipientIds = await this.getPresenceRecipientIds(userId);
        this.realtime.emitUserOnline(userId, recipientIds);
      } else {
        await this.persistPendingOffline(userId, transition.timestamp);
      }
    }
  }

  private async getPresenceRecipientIds(userId: number): Promise<number[]> {
    const chats = await this.prisma.chatParticipants.findMany({
      where: { userId },
      select: { chatId: true },
    });
    const chatIds = [...new Set(chats.map(({ chatId }) => chatId))];
    if (chatIds.length === 0) return [];

    const peers = await this.prisma.chatParticipants.findMany({
      where: { chatId: { in: chatIds }, userId: { not: userId } },
      select: { userId: true },
      distinct: ['userId'],
    });
    return peers.map(({ userId: peerId }) => peerId);
  }

  private async persistPendingOffline(
    userId: number,
    expectedTimestamp?: number,
  ): Promise<void> {
    const previous = this.persistenceQueues.get(userId) ?? Promise.resolve();
    const current = previous
      .catch(() => undefined)
      .then(async () => {
        const pendingKey = this.keys(userId).pending;
        const pendingValue = await this.redis.run((client) =>
          client.get(pendingKey),
        );
        const timestamp = Number(pendingValue);
        if (
          !pendingValue ||
          !Number.isFinite(timestamp) ||
          (expectedTimestamp !== undefined && timestamp < expectedTimestamp)
        ) {
          return;
        }
        try {
          const lastSeenAt = new Date(timestamp);
          await this.prisma.user.updateMany({
            where: {
              id: userId,
              OR: [{ lastSeenAt: null }, { lastSeenAt: { lt: lastSeenAt } }],
            },
            data: { lastSeenAt },
          });
          const user = await this.prisma.user.findUnique({
            where: { id: userId },
            select: { lastSeenAt: true },
          });
          if (!user?.lastSeenAt) return;
          const recipientIds = await this.getPresenceRecipientIds(userId);
          this.realtime.emitUserOffline(
            userId,
            user.lastSeenAt.toISOString(),
            recipientIds,
          );
          await this.redis.run((client) =>
            client.eval(CLEAR_PENDING_SCRIPT, {
              keys: [pendingKey],
              arguments: [pendingValue],
            }),
          );
        } catch {
          this.logger.warn('Could not persist an offline presence transition.');
        }
      });
    this.persistenceQueues.set(userId, current);
    try {
      await current;
    } finally {
      if (this.persistenceQueues.get(userId) === current) {
        this.persistenceQueues.delete(userId);
      }
    }
  }

  private async sweepSafely(): Promise<void> {
    try {
      await this.sweepExpiredConnections();
    } catch {
      this.logger.warn(
        'Presence sweep failed; it will retry on the next interval.',
      );
    }
  }
}
