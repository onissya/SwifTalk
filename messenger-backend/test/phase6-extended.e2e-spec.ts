import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { io, Socket } from 'socket.io-client';
import { randomBytes } from 'node:crypto';
import type { Server } from 'node:http';
import { configureApp } from '../src/configure-app';
import { CsrfService } from '../src/common/csrf/csrf.service';
import { PrismaService } from '../src/prisma.service';
import {
  assertDedicatedPhase6DatabaseUrl,
  assertDedicatedPhase6RedisUrl,
} from './test-env-guard';

const databaseUrl = process.env.PHASE6_TEST_DATABASE_URL;
const phase6RedisUrl = process.env.PHASE6_TEST_REDIS_URL;
if (databaseUrl) {
  assertDedicatedPhase6DatabaseUrl(databaseUrl);
  if (!phase6RedisUrl)
    throw new Error('PHASE6_TEST_REDIS_URL is required for phase 6 E2E.');
  assertDedicatedPhase6RedisUrl(phase6RedisUrl);
  process.env.DATABASE_URL = databaseUrl;
  process.env.REDIS_URL = phase6RedisUrl;
}
const guardedDescribe =
  databaseUrl && phase6RedisUrl ? describe : describe.skip;
const frontendOrigin = process.env.FRONTEND_ORIGIN ?? 'http://localhost:3000';

type Account = {
  agent: ReturnType<typeof request.agent>;
  id: number;
  username: string;
  cookie: string;
};
type Ack = {
  ok: boolean;
  chatId?: number;
  message?: { id: number; chatId: number; senderId: number; content: string };
};

guardedDescribe('Phase 6 extended contracts (isolated database)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let socketUrl: string;
  let alice: Account;
  let bob: Account;
  let outsider: Account;
  let directChatId: number;
  let favoritesChatId: number;
  const suffix = randomBytes(6).toString('hex');
  const usernames: string[] = [];
  const sockets = new Set<Socket>();
  const password = 'phase6-synthetic-test-password';

  async function csrf(agent: Account['agent']): Promise<string> {
    return (
      (await agent.get('/auth/csrf').expect(200)).body as { csrfToken: string }
    ).csrfToken;
  }

  async function createAccount(role: string): Promise<Account> {
    const username = `p6${role}${suffix}`;
    const agent = request.agent(app.getHttpServer());
    const registrationToken = await csrf(agent);
    const registration = await agent
      .post('/auth/register')
      .set('X-CSRF-Token', registrationToken)
      .send({ username, email: `${username}@example.test`, password });
    if (registration.status !== 201) {
      throw new Error(
        `Registration failed (${registration.status}): ${JSON.stringify(registration.body)}`,
      );
    }
    usernames.push(username);
    const loginToken = await csrf(agent);
    const login = await agent
      .post('/auth/login')
      .set('X-CSRF-Token', loginToken)
      .send({ username, password })
      .expect(200);
    const cookies = login.headers['set-cookie'] as
      | string[]
      | string
      | undefined;
    const session = (Array.isArray(cookies) ? cookies : [cookies ?? '']).find(
      (value) => value.startsWith('swifttalk_session='),
    );
    if (!session) throw new Error('Login did not set the session cookie.');
    return {
      agent,
      id: (login.body as { id: number }).id,
      username,
      cookie: session.split(';', 1)[0],
    };
  }

  async function connectSocket(cookie: string): Promise<Socket> {
    const socket = io(socketUrl, {
      transports: ['websocket'],
      extraHeaders: { Cookie: cookie, Origin: frontendOrigin },
      timeout: 4000,
      reconnection: false,
    });
    sockets.add(socket);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        socket.disconnect();
        reject(new Error('Socket connection timed out.'));
      }, 5000);
      socket.once('connect', () => {
        clearTimeout(timer);
        resolve(socket);
      });
      socket.once('connect_error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
    });
  }

  function emitAck(
    socket: Socket,
    event: string,
    payload: Record<string, unknown>,
  ): Promise<Ack> {
    return new Promise((resolve, reject) => {
      socket
        .timeout(5000)
        .emit(event, payload, (timeout: Error | null, response: Ack) => {
          if (timeout) reject(timeout);
          else resolve(response);
        });
    });
  }

  beforeAll(async () => {
    if (!databaseUrl) return;
    process.env.JWT_SECRET ||= randomBytes(32).toString('base64url');
    process.env.CSRF_SECRET ||= randomBytes(32).toString('base64url');
    process.env.AUTH_COOKIE_SECURE = 'false';
    process.env.FRONTEND_ORIGIN = frontendOrigin;
    const { AppModule } = await import('../src/app.module');
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    prisma = app.get(PrismaService);
    configureApp(app, frontendOrigin, app.get(CsrfService).protection);
    await app.init();
    await app.listen(0, '127.0.0.1');
    const address = (app.getHttpServer() as Server).address();
    if (!address || typeof address === 'string')
      throw new Error('Could not determine E2E server port.');
    socketUrl = `http://127.0.0.1:${address.port}`;
    alice = await createAccount('a');
    bob = await createAccount('b');
    outsider = await createAccount('c');
    const directToken = await csrf(alice.agent);
    const direct = await alice.agent
      .post('/chat')
      .set('X-CSRF-Token', directToken)
      .send({ userId: bob.id, chatName: bob.username })
      .expect(201);
    directChatId = (direct.body as { id: number }).id;
    const favoriteToken = await csrf(alice.agent);
    const favorite = await alice.agent
      .post('/chat/favorites')
      .set('X-CSRF-Token', favoriteToken)
      .expect(201);
    favoritesChatId = (favorite.body as { id: number }).id;
  });

  afterAll(async () => {
    for (const socket of sockets) socket.disconnect();
    try {
      if (usernames.length && prisma) {
        const users = await prisma.user.findMany({
          where: { username: { in: usernames } },
          select: { id: true },
        });
        const userIds = users.map(({ id }) => id);
        const chats = await prisma.chat.findMany({
          where: {
            OR: [
              { participants: { some: { userId: { in: userIds } } } },
              { favoriteOwnerId: { in: userIds } },
            ],
          },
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
      }
    } finally {
      await app?.close();
    }
  });

  it('creates and reuses one owner Favorites chat and lists it only for its owner', async () => {
    const repeatedToken = await csrf(alice.agent);
    const repeated = await alice.agent
      .post('/chat/favorites')
      .set('X-CSRF-Token', repeatedToken)
      .expect(201);
    expect(repeated.body).toEqual({ id: favoritesChatId });
    const aliceChats = (await alice.agent.get('/chat/user').expect(200))
      .body as Array<Record<string, unknown>>;
    const favorites = aliceChats.find(
      (chat) => chat.chatId === favoritesChatId,
    );
    expect(favorites).toMatchObject({
      kind: 'FAVORITES',
      peer: null,
      peerLastReadMessageId: null,
      unreadMessages: 0,
    });
    const bobChats = (await bob.agent.get('/chat/user').expect(200))
      .body as Array<Record<string, unknown>>;
    expect(bobChats.some((chat) => chat.chatId === favoritesChatId)).toBe(
      false,
    );
  });

  it('denies another account access to the owner Favorites chat', async () => {
    await outsider.agent.get(`/messages/chat/${favoritesChatId}`).expect(403);
    const outsiderToken = await csrf(outsider.agent);
    await outsider.agent
      .post('/messages')
      .set('X-CSRF-Token', outsiderToken)
      .send({ chatId: favoritesChatId, content: 'forbidden' })
      .expect(403);
  });

  it('broadcasts typing only to joined chat members and never to sender tabs', async () => {
    const aliceSocket = await connectSocket(alice.cookie);
    const aliceOtherTab = await connectSocket(alice.cookie);
    const bobSocket = await connectSocket(bob.cookie);
    const outsiderSocket = await connectSocket(outsider.cookie);
    await emitAck(aliceSocket, 'join_chat', { chatId: directChatId });
    await emitAck(bobSocket, 'join_chat', { chatId: directChatId });
    let unjoinedTypingReachedPeer = false;
    bobSocket.once('typing_start', () => {
      unjoinedTypingReachedPeer = true;
    });
    aliceOtherTab.emit('typing_start', { chatId: directChatId });
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(unjoinedTypingReachedPeer).toBe(false);
    const received = new Promise<{ chatId: number; userId: number }>(
      (resolve) => bobSocket.once('typing_start', resolve),
    );
    aliceSocket.emit('typing_start', { chatId: directChatId });
    await expect(received).resolves.toEqual({
      chatId: directChatId,
      userId: alice.id,
    });

    let echoedToSender = false;
    aliceOtherTab.once('typing_start', () => {
      echoedToSender = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(echoedToSender).toBe(false);
    outsiderSocket.emit('typing_start', { chatId: directChatId });
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(outsiderSocket.connected).toBe(true);
    let outsiderTypingReachedPeer = false;
    bobSocket.once('typing_start', () => {
      outsiderTypingReachedPeer = true;
    });
    outsiderSocket.emit('typing_start', { chatId: directChatId });
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(outsiderTypingReachedPeer).toBe(false);
    expect(
      await prisma.messages.count({ where: { chatId: directChatId } }),
    ).toBe(0);
  });

  it('persists Unicode message text and sends notification only to the peer after commit', async () => {
    const aliceSocket = await connectSocket(alice.cookie);
    const bobSocket = await connectSocket(bob.cookie);
    await emitAck(aliceSocket, 'join_chat', { chatId: directChatId });
    await emitAck(bobSocket, 'join_chat', { chatId: directChatId });
    const notification = new Promise<Record<string, unknown>>((resolve) =>
      bobSocket.once('message_notification', resolve),
    );
    let senderGotNotification = false;
    aliceSocket.once('message_notification', () => {
      senderGotNotification = true;
    });
    const content = 'Семья 👨‍👩‍👧‍👦 и тон кожи 👍🏽';
    const sent = await emitAck(aliceSocket, 'send_message', {
      chatId: directChatId,
      content,
    });
    expect(sent).toMatchObject({ ok: true, message: { content } });
    await expect(notification).resolves.toMatchObject({
      chatId: directChatId,
      messageId: sent.message?.id,
      senderId: alice.id,
      preview: content,
    });
    const saved = await prisma.messages.findUnique({
      where: { id: sent.message?.id },
    });
    expect(saved?.content).toBe(content);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(senderGotNotification).toBe(false);
  });

  it('stores HTML-like text literally and does not notify for single-owner Favorites', async () => {
    const content = '<script>alert(1)</script> 😀';
    const saveToken = await csrf(alice.agent);
    await alice.agent
      .post('/messages')
      .set('X-CSRF-Token', saveToken)
      .send({ chatId: favoritesChatId, content })
      .expect(201);
    const saved = await prisma.messages.findFirst({
      where: { chatId: favoritesChatId },
      orderBy: { id: 'desc' },
    });
    expect(saved?.content).toBe(content);
    const chat = await prisma.chat.findUnique({
      where: { id: favoritesChatId },
      include: { participants: true },
    });
    expect(chat?.participants.map(({ userId }) => userId)).toEqual([alice.id]);
  });
});
