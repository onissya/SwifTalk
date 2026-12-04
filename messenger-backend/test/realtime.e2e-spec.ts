import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { io, Socket } from 'socket.io-client';
import * as jwt from 'jsonwebtoken';
import { randomBytes } from 'node:crypto';
import type { Server } from 'node:http';
import { configureApp } from '../src/configure-app';
import { CsrfService } from '../src/common/csrf/csrf.service';
import { PrismaService } from '../src/prisma.service';
import { assertDedicatedTestDatabaseUrl } from './test-env-guard';

const databaseUrl = process.env.PHASE4_TEST_DATABASE_URL;
if (databaseUrl) {
  assertDedicatedTestDatabaseUrl(databaseUrl, 'PHASE4_TEST_DATABASE_URL');
  process.env.DATABASE_URL = databaseUrl;
}
const guardedDescribe = databaseUrl ? describe : describe.skip;
const frontendOrigin = process.env.FRONTEND_ORIGIN ?? 'http://localhost:3000';

type Account = {
  agent: ReturnType<typeof request.agent>;
  id: number;
  username: string;
  cookie: string;
};
type AckResult = {
  ok: boolean;
  chatId?: number;
  lastReadMessageId?: number;
  message?: { id: number; chatId: number; senderId: number; content: string };
  error?: { code: string; message: string };
};

guardedDescribe(
  'Phase 4 Socket.IO realtime contracts (guarded database)',
  () => {
    let app: INestApplication<App>;
    let prisma: PrismaService;
    let socketUrl: string;
    const suffix = randomBytes(6).toString('hex');
    const password = 'phase4-synthetic-test-password';
    const usernames: string[] = [];
    const sockets = new Set<Socket>();

    async function csrf(agent: Account['agent']): Promise<string> {
      const response = await agent.get('/auth/csrf').expect(200);
      return (response.body as { csrfToken: string }).csrfToken;
    }

    async function createAccount(role: string): Promise<Account> {
      const username = `p4${role}${suffix}`;
      const agent = request.agent(app.getHttpServer());
      const registrationToken = await csrf(agent);
      await agent
        .post('/auth/register')
        .set('X-CSRF-Token', registrationToken)
        .send({
          username,
          email: `${username}@example.test`,
          password,
        })
        .expect(201);
      usernames.push(username);
      const loginToken = await csrf(agent);
      const login = await agent
        .post('/auth/login')
        .set('X-CSRF-Token', loginToken)
        .send({ username, password })
        .expect(200);
      const userId = (login.body as { id: number }).id;
      const setCookieHeader: unknown = login.headers['set-cookie'];
      const setCookies: string[] = Array.isArray(setCookieHeader)
        ? setCookieHeader.filter(
            (value: unknown): value is string => typeof value === 'string',
          )
        : typeof setCookieHeader === 'string'
          ? [setCookieHeader]
          : [];
      const session = setCookies.find((cookie) =>
        cookie.startsWith('swifttalk_session='),
      );
      if (!session) throw new Error('Login did not set the session cookie.');
      return {
        agent,
        id: userId,
        username,
        cookie: session.split(';', 1)[0],
      };
    }

    function connectSocket(
      cookie?: string,
      origin: string | null = frontendOrigin,
      transport: 'polling' | 'websocket' = 'websocket',
    ): Promise<Socket> {
      const extraHeaders: Record<string, string> = {};
      if (cookie) extraHeaders.Cookie = cookie;
      if (origin !== null) extraHeaders.Origin = origin;
      const socket = io(socketUrl, {
        transports: [transport],
        extraHeaders,
        timeout: 3000,
        reconnection: false,
      });
      sockets.add(socket);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          socket.disconnect();
          reject(new Error('Socket connection timed out.'));
        }, 4000);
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

    async function connectionRejected(
      cookie: string | undefined,
      origin: string | null,
      transport: 'polling' | 'websocket',
      code?: string,
    ): Promise<boolean> {
      try {
        const socket = await connectSocket(cookie, origin, transport);
        socket.disconnect();
        return false;
      } catch (error) {
        if (!code) return true;
        return (
          (error as Error & { data?: { code?: string } }).data?.code === code
        );
      }
    }

    function emitAck(
      socket: Socket,
      event: string,
      payload: Record<string, unknown>,
    ): Promise<AckResult> {
      return new Promise((resolve, reject) => {
        socket
          .timeout(10_000)
          .emit(
            event,
            payload,
            (timeout: Error | null, response: AckResult) => {
              if (timeout) reject(timeout);
              else resolve(response);
            },
          );
      });
    }

    beforeAll(async () => {
      if (!databaseUrl) return;
      process.env.DATABASE_URL = databaseUrl;
      if (!process.env.JWT_SECRET || !process.env.CSRF_SECRET) {
        throw new Error('Phase 4 E2E JWT and CSRF secrets are required.');
      }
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
      if (!address || typeof address === 'string') {
        throw new Error('Could not determine the E2E server port.');
      }
      socketUrl = `http://127.0.0.1:${address.port}`;
    });

    afterAll(async () => {
      for (const socket of sockets) socket.disconnect();
      try {
        if (usernames.length && prisma) {
          const users = await prisma.user.findMany({
            where: { username: { in: usernames } },
            select: { id: true },
          });
          const ids = users.map((user) => user.id);
          const chats = await prisma.chat.findMany({
            where: {
              participants: { some: { userId: { in: ids } } },
            },
            select: { id: true },
          });
          const chatIds = chats.map((chat) => chat.id);
          await prisma.messages.deleteMany({
            where: { chatId: { in: chatIds } },
          });
          await prisma.chatParticipants.deleteMany({
            where: { chatId: { in: chatIds } },
          });
          await prisma.chat.deleteMany({ where: { id: { in: chatIds } } });
          await prisma.user.deleteMany({ where: { id: { in: ids } } });
        }
      } finally {
        await app?.close();
      }
    });

    it('rejects missing credentials and untrusted or absent Origin on both transports', async () => {
      const valid = await createAccount('a');
      const expiredCookie = `swifttalk_session=${jwt.sign(
        { sub: valid.id },
        process.env.JWT_SECRET!,
        { expiresIn: -1 },
      )}`;
      for (const transport of ['polling', 'websocket'] as const) {
        expect(
          await connectionRejected(
            valid.cookie,
            'https://evil.example',
            transport,
          ),
        ).toBe(true);
        expect(await connectionRejected(valid.cookie, null, transport)).toBe(
          true,
        );
        expect(
          await connectionRejected(
            undefined,
            frontendOrigin,
            transport,
            'UNAUTHORIZED',
          ),
        ).toBe(true);
        expect(
          await connectionRejected(
            'swifttalk_session=malformed',
            frontendOrigin,
            transport,
            'UNAUTHORIZED',
          ),
        ).toBe(true);
        expect(
          await connectionRejected(
            expiredCookie,
            frontendOrigin,
            transport,
            'UNAUTHORIZED',
          ),
        ).toBe(true);
      }
    });

    it('authenticates cookie clients, enforces membership, persists and broadcasts once, and revokes on logout', async () => {
      const alice = await createAccount('b');
      const bob = await createAccount('c');
      const outsider = await createAccount('d');
      const createToken = await csrf(alice.agent);
      const chatResponse = await alice.agent
        .post('/chat')
        .set('X-CSRF-Token', createToken)
        .send({ userId: bob.id, chatName: bob.username })
        .expect(201);
      const chatId = (chatResponse.body as { id: number }).id;

      const aliceSocket = await connectSocket(alice.cookie);
      const bobSocket = await connectSocket(bob.cookie);
      const outsiderSocket = await connectSocket(outsider.cookie);
      const aliceJoin = await emitAck(aliceSocket, 'join_chat', { chatId });
      const bobJoin = await emitAck(bobSocket, 'join_chat', { chatId });
      expect(aliceJoin).toEqual({ ok: true, chatId });
      expect(bobJoin).toEqual({ ok: true, chatId });

      const denied = await emitAck(outsiderSocket, 'join_chat', { chatId });
      expect(denied).toEqual({
        ok: false,
        error: { code: 'FORBIDDEN', message: 'Forbidden' },
      });
      expect(
        await emitAck(outsiderSocket, 'send_message', {
          chatId,
          content: 'should not persist',
        }),
      ).toEqual({
        ok: false,
        error: { code: 'FORBIDDEN', message: 'Forbidden' },
      });
      expect(
        await emitAck(outsiderSocket, 'read_messages', {
          chatId,
          lastMessageId: 1,
        }),
      ).toEqual({
        ok: false,
        error: { code: 'FORBIDDEN', message: 'Forbidden' },
      });
      expect(await prisma.messages.count({ where: { chatId } })).toBe(0);
      expect(outsiderSocket.connected).toBe(true);

      const broadcast = new Promise<AckResult>((resolve) =>
        bobSocket.once('new_message', resolve),
      );
      const sent = await emitAck(aliceSocket, 'send_message', {
        chatId,
        content: 'phase four realtime',
      });
      const received = await broadcast;
      expect(sent).toMatchObject({
        ok: true,
        message: { chatId, content: 'phase four realtime' },
      });
      expect(received).toMatchObject({
        id: sent.message?.id,
        chatId,
        senderId: alice.id,
        content: 'phase four realtime',
      });
      expect(await prisma.messages.count({ where: { chatId } })).toBe(1);

      const messageId = sent.message?.id;
      if (!messageId)
        throw new Error('Message acknowledgement did not include an id.');
      const readBroadcast = new Promise<AckResult>((resolve) =>
        aliceSocket.once('messages_read', resolve),
      );
      const read = await emitAck(bobSocket, 'read_messages', {
        chatId,
        lastMessageId: messageId,
      });
      expect(read).toMatchObject({
        ok: true,
        chatId,
        lastReadMessageId: messageId,
      });
      expect(await readBroadcast).toMatchObject({
        chatId,
        userId: bob.id,
        lastReadMessageId: messageId,
      });

      const logoutToken = await csrf(alice.agent);
      await alice.agent
        .post('/auth/logout')
        .set('X-CSRF-Token', logoutToken)
        .expect(204);
      await new Promise<void>((resolve, reject) => {
        if (!aliceSocket.connected) return resolve();
        const timer = setTimeout(
          () => reject(new Error('Logout did not close the socket.')),
          3000,
        );
        aliceSocket.once('disconnect', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    });
  },
);
