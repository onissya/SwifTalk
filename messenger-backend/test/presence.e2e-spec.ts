import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomBytes } from 'node:crypto';
import * as jwt from 'jsonwebtoken';
import { io, Socket } from 'socket.io-client';
import type { Server } from 'node:http';
import { configureApp } from '../src/configure-app';
import { CsrfService } from '../src/common/csrf/csrf.service';
import { PrismaService } from '../src/prisma.service';
import { PresenceService } from '../src/realtime/presence.service';
import { RedisService } from '../src/redis/redis.service';
import { ChatService } from '../src/chat/chat.service';
import {
  assertDedicatedTestDatabaseUrl,
  assertDedicatedTestRedisUrl,
} from './test-env-guard';

const databaseUrl = process.env.PHASE5_TEST_DATABASE_URL;
if (databaseUrl) {
  assertDedicatedTestDatabaseUrl(databaseUrl, 'PHASE5_TEST_DATABASE_URL');
  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) throw new Error('Presence E2E tests require REDIS_URL.');
  assertDedicatedTestRedisUrl(redisUrl, 'REDIS_URL');
  process.env.DATABASE_URL = databaseUrl;
}
const guardedDescribe = databaseUrl ? describe : describe.skip;
const frontendOrigin = process.env.FRONTEND_ORIGIN ?? 'http://localhost:3000';

guardedDescribe('Phase 5 Redis presence (isolated databases only)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let presence: PresenceService;
  let redis: RedisService;
  let chatService: ChatService;
  let socketUrl: string;
  const suffix = randomBytes(8).toString('hex');
  const userIds: number[] = [];
  const sockets = new Set<Socket>();
  const password = 'presence-e2e-test-only';

  async function createUser(role: string) {
    const user = await prisma.user.create({
      data: {
        username: `presence${role}${suffix}`,
        email: `presence-${role}-${suffix}@example.test`,
        password,
      },
    });
    userIds.push(user.id);
    return user;
  }

  function connect(userId: number): Promise<Socket> {
    const session = jwt.sign({ sub: userId }, process.env.JWT_SECRET!, {
      expiresIn: '1h',
    });
    const socket = io(socketUrl, {
      transports: ['websocket'],
      extraHeaders: {
        Cookie: `swifttalk_session=${session}`,
        Origin: frontendOrigin,
      },
      timeout: 5000,
      reconnection: false,
    });
    sockets.add(socket);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        socket.disconnect();
        reject(new Error('Presence socket connection timed out.'));
      }, 6000);
      socket.once('connect', () => {
        clearTimeout(timer);
        resolve(socket);
      });
      socket.once('connect_error', (error) => {
        clearTimeout(timer);
        socket.disconnect();
        reject(error);
      });
    });
  }

  async function waitFor(
    predicate: () => Promise<boolean>,
    timeoutMs = 10_000,
  ): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (await predicate()) return;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error('Presence state did not reach the expected value.');
  }

  function waitForEvent<T extends { userId: number }>(
    socket: Socket,
    event: 'user_online' | 'user_offline',
    userId: number,
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        socket.off(event, onEvent);
        reject(new Error(`Timed out waiting for ${event} for user ${userId}.`));
      }, 10_000);
      const onEvent = (payload: T) => {
        if (payload.userId !== userId) return;
        clearTimeout(timer);
        socket.off(event, onEvent);
        resolve(payload);
      };
      socket.on(event, onEvent);
    });
  }

  async function status(userId: number) {
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { lastSeenAt: true },
    });
    return (
      await presence.getStatuses([{ id: userId, lastSeenAt: user.lastSeenAt }])
    ).get(userId);
  }

  beforeAll(async () => {
    if (!databaseUrl) return;
    if (!process.env.JWT_SECRET || !process.env.CSRF_SECRET) {
      throw new Error('Phase 5 E2E JWT and CSRF secrets are required.');
    }
    process.env.DATABASE_URL = databaseUrl;
    const { AppModule } = await import('../src/app.module');
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    prisma = app.get(PrismaService);
    presence = app.get(PresenceService);
    redis = app.get(RedisService);
    chatService = app.get(ChatService);
    configureApp(app, frontendOrigin, app.get(CsrfService).protection);
    await app.init();
    await app.listen(0, '127.0.0.1');
    const address = (app.getHttpServer() as Server).address();
    if (!address || typeof address === 'string') {
      throw new Error('Could not determine the presence E2E server port.');
    }
    socketUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    for (const socket of sockets) socket.disconnect();
    try {
      if (userIds.length && prisma) {
        const chats = await prisma.chat.findMany({
          where: { participants: { some: { userId: { in: userIds } } } },
          select: { id: true },
        });
        const chatIds = chats.map(({ id }) => id);
        await prisma.messages.deleteMany({
          where: { chatId: { in: chatIds } },
        });
        await prisma.chatParticipants.deleteMany({
          where: { chatId: { in: chatIds } },
        });
        await prisma.chat.deleteMany({ where: { id: { in: chatIds } } });
        await prisma.user.deleteMany({ where: { id: { in: userIds } } });
        for (const userId of userIds) {
          let cursor = '0';
          do {
            const page = await redis.run((client) =>
              client.scan(cursor, {
                MATCH: `swifttalk:presence:user:${userId}:*`,
                COUNT: 100,
              }),
            );
            cursor = page.cursor;
            if (page.keys.length) {
              await redis.run((client) => client.del(page.keys));
            }
          } while (cursor !== '0');
        }
      }
    } finally {
      await app?.close();
    }
  });

  it('keeps a user online until the last socket disconnects and restores it on reconnect', async () => {
    const user = await createUser('multi');
    const observer = await createUser('observer');
    const unrelated = await createUser('unrelated');
    await chatService.createChat(user.id, observer.id, observer.username);
    const unrelatedSocket = await connect(unrelated.id);
    const unrelatedEvents: number[] = [];
    unrelatedSocket.on('user_online', ({ userId }: { userId: number }) =>
      unrelatedEvents.push(userId),
    );
    const observerSocket = await connect(observer.id);
    const onlineEvent = waitForEvent<{ userId: number }>(
      observerSocket,
      'user_online',
      user.id,
    );
    const first = await connect(user.id);
    const second = await connect(user.id);
    await expect(onlineEvent).resolves.toEqual({ userId: user.id });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(unrelatedEvents).not.toContain(user.id);
    await waitFor(async () => (await status(user.id))?.status === 'online');

    first.disconnect();
    await waitFor(async () =>
      redis
        .run((client) =>
          client.zCard(`swifttalk:presence:user:${user.id}:connections`),
        )
        .then((count) => count === 1),
    );
    expect((await status(user.id))?.status).toBe('online');

    const offlineEvent = waitForEvent<{ userId: number; lastSeenAt: string }>(
      observerSocket,
      'user_offline',
      user.id,
    );
    second.disconnect();
    const offline = await offlineEvent;
    expect(offline.userId).toBe(user.id);
    await waitFor(async () => (await status(user.id))?.status === 'offline');
    expect((await status(user.id))?.lastSeenAt?.toISOString()).toBe(
      offline.lastSeenAt,
    );

    const reconnectOnline = waitForEvent<{ userId: number }>(
      observerSocket,
      'user_online',
      user.id,
    );
    const reconnected = await connect(user.id);
    await expect(reconnectOnline).resolves.toEqual({ userId: user.id });
    await waitFor(async () => (await status(user.id))?.status === 'online');
    reconnected.disconnect();
    await waitFor(async () => (await status(user.id))?.status === 'offline');
    observerSocket.disconnect();
    unrelatedSocket.disconnect();
  });

  it('expires presence after the final socket heartbeat stops', async () => {
    const user = await createUser('expiry');
    const socket = await connect(user.id);
    await waitFor(async () => (await status(user.id))?.status === 'online');
    // This client intentionally sends no heartbeat; keep the transport open to
    // exercise the Redis lease and server sweeper rather than clean disconnect.
    await waitFor(async () => {
      const snapshot = await status(user.id);
      return (
        snapshot?.status === 'offline' && snapshot.lastSeenAt instanceof Date
      );
    }, 90_000);
    socket.disconnect();
  }, 100_000);
});
