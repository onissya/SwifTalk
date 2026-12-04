import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { randomBytes } from 'node:crypto';
import { configureApp } from '../src/configure-app';
import { CsrfService } from '../src/common/csrf/csrf.service';
import { PrismaService } from '../src/prisma.service';
import { assertDedicatedTestDatabaseUrl } from './test-env-guard';

const disposableUrl = process.env.PHASE3_TEST_DATABASE_URL;
if (disposableUrl)
  assertDedicatedTestDatabaseUrl(disposableUrl, 'PHASE3_TEST_DATABASE_URL');
const suite = disposableUrl ? describe : describe.skip;

type RegisteredUser = { id: number; username: string };
type CsrfResponse = { csrfToken: string };

suite('Phase 3 chat messaging (disposable database only)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const usernames: string[] = [];
  const suffix = randomBytes(8).toString('hex');
  const password = 'phase3-test-password';

  async function csrfToken(agent: ReturnType<typeof request.agent>) {
    const response = await agent.get('/auth/csrf').expect(200);
    return (response.body as CsrfResponse).csrfToken;
  }

  async function registerAndLogin(
    agent: ReturnType<typeof request.agent>,
    username: string,
    role: string,
  ): Promise<RegisteredUser> {
    const email = `p3-${suffix}-${role}@example.test`;
    const registrationToken = await csrfToken(agent);
    const registration = await agent
      .post('/auth/register')
      .set('X-CSRF-Token', registrationToken)
      .send({ username, email, password });
    if (registration.status !== 201) {
      const errorBody = registration.body as {
        code?: string;
        message?: string;
      };
      throw new Error(
        `Test registration failed (${registration.status}): ${errorBody.code ?? 'unknown'} ${errorBody.message ?? ''}`,
      );
    }
    usernames.push(username);
    const loginToken = await csrfToken(agent);
    await agent
      .post('/auth/login')
      .set('X-CSRF-Token', loginToken)
      .send({ username, password })
      .expect(200);
    const response = await agent.get('/auth/me').expect(200);
    return response.body as RegisteredUser;
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = disposableUrl;
    process.env.JWT_SECRET = randomBytes(32).toString('base64url');
    process.env.CSRF_SECRET = randomBytes(32).toString('base64url');
    process.env.AUTH_COOKIE_SECURE = 'false';
    process.env.REDIS_URL ??= 'redis://localhost:6379/1';
    process.env.FRONTEND_ORIGIN = 'http://localhost:3000';

    const { AppModule } = await import('../src/app.module');
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    prisma = app.get(PrismaService);
    configureApp(
      app,
      process.env.FRONTEND_ORIGIN,
      app.get(CsrfService).protection,
    );
    await app.init();
  });

  afterAll(async () => {
    try {
      if (usernames.length > 0) {
        const createdUsers = await prisma.user.findMany({
          where: { username: { in: usernames } },
          select: { id: true, username: true },
        });
        const userIds = createdUsers.map((user) => user.id);
        const firstId = createdUsers.find(
          (user) => user.username === `p3a${suffix}`,
        )?.id;
        const secondId = createdUsers.find(
          (user) => user.username === `p3b${suffix}`,
        )?.id;
        if (firstId !== undefined && secondId !== undefined) {
          const directPairKey = [firstId, secondId]
            .sort((a, b) => a - b)
            .join(':');
          const chats = await prisma.chat.findMany({
            where: { directPairKey },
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
        }
        await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      }
    } finally {
      await app?.close();
    }
  });

  it('creates_lists_sends_reads_and_denies_non_member_access', async () => {
    const firstAgent = request.agent(app.getHttpServer());
    const secondAgent = request.agent(app.getHttpServer());
    const outsiderAgent = request.agent(app.getHttpServer());
    const first = await registerAndLogin(firstAgent, `p3a${suffix}`, 'a');
    const second = await registerAndLogin(secondAgent, `p3b${suffix}`, 'b');
    await registerAndLogin(outsiderAgent, `p3c${suffix}`, 'c');

    const createToken = await csrfToken(firstAgent);
    const created = await firstAgent
      .post('/chat')
      .set('X-CSRF-Token', createToken)
      .send({ userId: second.id, chatName: second.username })
      .expect(201);
    const chatId = (created.body as { id: number }).id;
    expect(typeof chatId).toBe('number');

    for (const [agent, peer] of [
      [firstAgent, second],
      [secondAgent, first],
    ] as const) {
      const list = await agent.get('/chat/user').expect(200);
      const chat = (list.body as Array<Record<string, unknown>>).find(
        (item) => item.chatId === chatId,
      );
      expect(chat).toMatchObject({
        chatId,
        peer: { id: peer.id, username: peer.username },
        lastMessage: null,
        lastMessageAt: null,
        unreadMessages: 0,
      });
      expect(chat?.peer).not.toHaveProperty('email');
    }

    const sendToken = await csrfToken(firstAgent);
    const sent = await firstAgent
      .post('/messages')
      .set('X-CSRF-Token', sendToken)
      .send({ chatId, content: '<b>hello</b>' })
      .expect(201);
    const messageId = (sent.body as { id: number }).id;

    const unreadList = await secondAgent.get('/chat/user').expect(200);
    expect(
      (
        unreadList.body as Array<{ chatId: number; unreadMessages: number }>
      ).find((item) => item.chatId === chatId)?.unreadMessages,
    ).toBe(1);

    const history = await secondAgent
      .get(`/messages/chat/${chatId}?limit=20`)
      .expect(200);
    const historyMessages = history.body as Array<{
      id: number;
      chatId: number;
      senderId: number;
      content: string;
      createdAt: string;
    }>;
    expect(historyMessages).toHaveLength(1);
    expect(historyMessages[0]).toMatchObject({
      id: messageId,
      chatId,
      senderId: first.id,
      content: '<b>hello</b>',
    });
    expect(typeof historyMessages[0]?.createdAt).toBe('string');

    const denied = await outsiderAgent
      .get(`/messages/chat/${chatId}`)
      .expect(403);
    expect(JSON.stringify(denied.body)).not.toContain('<b>hello</b>');

    const readToken = await csrfToken(secondAgent);
    await secondAgent
      .post(`/chat/${chatId}/read`)
      .set('X-CSRF-Token', readToken)
      .send({ lastMessageId: messageId })
      .expect(201);
    const readList = await secondAgent.get('/chat/user').expect(200);
    expect(
      (readList.body as Array<{ chatId: number; unreadMessages: number }>).find(
        (item) => item.chatId === chatId,
      )?.unreadMessages,
    ).toBe(0);
  });
});
