import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { randomBytes } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import type { Server } from 'node:http';
import sharp from 'sharp';
import { configureApp } from '../src/configure-app';
import { CsrfService } from '../src/common/csrf/csrf.service';
import { PrismaService } from '../src/prisma.service';
import { AttachmentStorageService } from '../src/attachments/attachment-storage.service';
import {
  assertDedicatedPhase7DatabaseUrl,
  assertDedicatedPhase7RedisUrl,
} from './test-env-guard';

const databaseUrl = process.env.PHASE7_TEST_DATABASE_URL;
const redisUrl = process.env.PHASE7_TEST_REDIS_URL;
if (databaseUrl) {
  assertDedicatedPhase7DatabaseUrl(databaseUrl);
  if (!redisUrl) throw new Error('PHASE7_TEST_REDIS_URL is required.');
  assertDedicatedPhase7RedisUrl(redisUrl);
  process.env.DATABASE_URL = databaseUrl;
  process.env.REDIS_URL = redisUrl;
}
process.env.UPLOAD_STORAGE_DIR ||= '/tmp/swiftalk-phase7-uploads';
const guardedDescribe = databaseUrl && redisUrl ? describe : describe.skip;
const frontendOrigin = process.env.FRONTEND_ORIGIN ?? 'http://localhost:3000';
type Account = {
  agent: ReturnType<typeof request.agent>;
  id: number;
  username: string;
};

guardedDescribe('Phase 7 image attachment contracts', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let storage: AttachmentStorageService;
  let chatId: number;
  let alice: Account;
  let bob: Account;
  let outsider: Account;
  let tinyPng: Buffer;
  const usernames: string[] = [];
  const suffix = randomBytes(6).toString('hex');
  const password = 'phase7-synthetic-test-password';

  async function csrf(agent: Account['agent']): Promise<string> {
    return (
      (await agent.get('/auth/csrf').expect(200)).body as { csrfToken: string }
    ).csrfToken;
  }

  async function createAccount(role: string): Promise<Account> {
    const username = `p7${role}${suffix}`;
    const agent = request.agent(app.getHttpServer());
    const registrationToken = await csrf(agent);
    await agent
      .post('/auth/register')
      .set('X-CSRF-Token', registrationToken)
      .send({ username, email: `${username}@example.test`, password })
      .expect(201);
    usernames.push(username);
    const loginToken = await csrf(agent);
    const login = await agent
      .post('/auth/login')
      .set('X-CSRF-Token', loginToken)
      .send({ username, password })
      .expect(200);
    const loginBody = login.body as { id: number };
    return { agent, id: loginBody.id, username };
  }

  beforeAll(async () => {
    tinyPng = await sharp({
      create: {
        width: 1,
        height: 1,
        channels: 3,
        background: { r: 40, g: 80, b: 120 },
      },
    })
      .png()
      .toBuffer();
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
    storage = app.get(AttachmentStorageService);
    configureApp(app, frontendOrigin, app.get(CsrfService).protection);
    await app.init();
    await app.listen(0, '127.0.0.1');
    const address = (app.getHttpServer() as Server).address();
    if (!address || typeof address === 'string')
      throw new Error('E2E port unavailable.');

    alice = await createAccount('a');
    bob = await createAccount('b');
    outsider = await createAccount('c');
    const token = await csrf(alice.agent);
    const chat = await alice.agent
      .post('/chat')
      .set('X-CSRF-Token', token)
      .send({ userId: bob.id, chatName: bob.username })
      .expect(201);
    chatId = (chat.body as { id: number }).id;
  });

  afterAll(async () => {
    if (prisma && usernames.length) {
      const users = await prisma.user.findMany({
        where: { username: { in: usernames } },
        select: { id: true, avatarStorageKey: true },
      });
      const userIds = users.map((user) => user.id);
      const chats = await prisma.chat.findMany({
        where: { participants: { some: { userId: { in: userIds } } } },
        select: { id: true },
      });
      const chatIds = chats.map(({ id }) => id);
      const attachments = await prisma.messageAttachment.findMany({
        where: { message: { chatId: { in: chatIds } } },
        select: { storageKey: true },
      });
      for (const key of [
        ...attachments.map(({ storageKey }) => storageKey),
        ...users.flatMap(({ avatarStorageKey }) =>
          avatarStorageKey ? [avatarStorageKey] : [],
        ),
      ]) {
        await storage?.removeStoredImage(key);
      }
      await prisma.messages.deleteMany({ where: { chatId: { in: chatIds } } });
      await prisma.chatParticipants.deleteMany({
        where: { chatId: { in: chatIds } },
      });
      await prisma.chat.deleteMany({ where: { id: { in: chatIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await app?.close();
  });

  it('stores and serves an authorized image while blocking outsiders and unsafe uploads', async () => {
    const token = await csrf(alice.agent);
    const upload = await alice.agent
      .post(`/messages/chat/${chatId}/image`)
      .set('X-CSRF-Token', token)
      .attach('file', tinyPng, {
        filename: 'ignored-name.png',
        contentType: 'application/octet-stream',
      })
      .expect(201);

    const imageMessage = upload.body as {
      chatId: number;
      senderId: number;
      content: string;
      attachment: { id: number; mimeType: string; sizeBytes: number };
    };
    expect(imageMessage).toMatchObject({
      chatId,
      senderId: alice.id,
      content: '',
      attachment: { mimeType: 'image/png', sizeBytes: tinyPng.length },
    });
    expect(JSON.stringify(imageMessage)).not.toMatch(
      /storageKey|uploads|\.tmp/,
    );
    const attachmentId = imageMessage.attachment.id;

    const ownRead = await alice.agent
      .get(`/messages/attachments/${attachmentId}`)
      .expect(200);
    expect(ownRead.headers['content-type']).toBe('image/png');
    await expect(
      sharp(ownRead.body as Buffer).metadata(),
    ).resolves.toMatchObject({
      format: 'png',
      width: 1,
      height: 1,
    });
    expect(ownRead.headers['x-content-type-options']).toBe('nosniff');
    expect(ownRead.headers['cache-control']).toContain('private');
    await bob.agent.get(`/messages/attachments/${attachmentId}`).expect(200);
    const outsiderRead = await outsider.agent
      .get(`/messages/attachments/${attachmentId}`)
      .expect(404);
    const missingRead = await outsider.agent
      .get('/messages/attachments/2147483647')
      .expect(404);
    const expectedNotFound = {
      statusCode: 404,
      code: 'NOT_FOUND',
      message: 'Image not found',
    };
    expect(outsiderRead.body).toMatchObject(expectedNotFound);
    expect(missingRead.body).toMatchObject(expectedNotFound);

    const history = await bob.agent.get(`/messages/chat/${chatId}`).expect(200);
    const historyMessages = history.body as Array<{
      attachment: typeof imageMessage.attachment | null;
    }>;
    expect(historyMessages[0].attachment).toEqual(imageMessage.attachment);

    const invalidToken = await csrf(alice.agent);
    const invalid = await alice.agent
      .post(`/messages/chat/${chatId}/image`)
      .set('X-CSRF-Token', invalidToken)
      .attach('file', Buffer.from('<svg><script>alert(1)</script></svg>'), {
        filename: 'fake.png',
        contentType: 'image/png',
      })
      .expect(415);
    expect(JSON.stringify(invalid.body as Record<string, unknown>)).not.toMatch(
      /fake\.png|uploads|\.tmp/,
    );
    expect(await readdir(storage.temporaryDirectory)).toEqual([]);

    const anonymous = request.agent(app.getHttpServer());
    const anonymousToken = await csrf(anonymous);
    await anonymous
      .post(`/messages/chat/${chatId}/image`)
      .set('X-CSRF-Token', anonymousToken)
      .attach('file', tinyPng, 'anonymous.png')
      .expect(401);
    expect(await readdir(storage.temporaryDirectory)).toEqual([]);

    const outsiderToken = await csrf(outsider.agent);
    await outsider.agent
      .post(`/messages/chat/${chatId}/image`)
      .set('X-CSRF-Token', outsiderToken)
      .attach('file', tinyPng, 'outsider.png')
      .expect(403);
    expect(await readdir(storage.temporaryDirectory)).toEqual([]);

    const malformedToken = await csrf(alice.agent);
    await alice.agent
      .post('/messages/chat/1e2/image')
      .set('X-CSRF-Token', malformedToken)
      .attach('file', tinyPng, 'ignored.png')
      .expect(400);
    expect(await readdir(storage.temporaryDirectory)).toEqual([]);

    const oversizedToken = await csrf(alice.agent);
    await alice.agent
      .post(`/messages/chat/${chatId}/image`)
      .set('X-CSRF-Token', oversizedToken)
      .attach('file', Buffer.alloc(10_000_001), 'oversized.png')
      .expect(413);
    expect(await readdir(storage.temporaryDirectory)).toEqual([]);

    const stored = await prisma.messageAttachment.findUniqueOrThrow({
      where: { id: attachmentId },
      select: { storageKey: true },
    });
    await storage.removeStoredImage(stored.storageKey);
    await alice.agent.get(`/messages/attachments/${attachmentId}`).expect(404);
    await alice.agent.get(`/messages/chat/${chatId}`).expect(200);
  });

  it('uploads, replaces, reads, and removes only the authenticated user avatar', async () => {
    const token = await csrf(alice.agent);
    const upload = await alice.agent
      .post('/users/me/avatar')
      .set('X-CSRF-Token', token)
      .attach('file', tinyPng, 'profile.png')
      .expect(201);
    const avatarResponse = upload.body as { avatarUrl: string };
    expect(avatarResponse.avatarUrl).toBe(`/users/${alice.username}/avatar`);
    expect(JSON.stringify(avatarResponse)).not.toMatch(
      /avatarStorageKey|uploads/,
    );
    await request(app.getHttpServer())
      .get(avatarResponse.avatarUrl)
      .expect(401);
    expect((await outsider.agent.get(avatarResponse.avatarUrl)).body).toEqual(
      tinyPng,
    );
    const profile = await outsider.agent
      .get(`/users/${alice.username}`)
      .expect(200);
    expect((profile.body as { avatarUrl: string }).avatarUrl).toBe(
      avatarResponse.avatarUrl,
    );
    expect(
      JSON.stringify(profile.body as Record<string, unknown>),
    ).not.toContain('avatarStorageKey');

    const aliceAvatarKey = await prisma.user.findUniqueOrThrow({
      where: { id: alice.id },
      select: { avatarStorageKey: true },
    });
    const bobToken = await csrf(bob.agent);
    await bob.agent
      .post('/users/me/avatar')
      .set('X-CSRF-Token', bobToken)
      .attach('file', tinyPng, 'bob.png')
      .expect(201);
    await expect(
      prisma.user.findUniqueOrThrow({
        where: { id: alice.id },
        select: { avatarStorageKey: true },
      }),
    ).resolves.toEqual(aliceAvatarKey);
    const removeBobToken = await csrf(bob.agent);
    await bob.agent
      .delete('/users/me/avatar')
      .set('X-CSRF-Token', removeBobToken)
      .expect(200);

    const oldAvatar = await prisma.user.findUniqueOrThrow({
      where: { id: alice.id },
      select: { avatarStorageKey: true },
    });
    const replaceToken = await csrf(alice.agent);
    await alice.agent
      .post('/users/me/avatar')
      .set('X-CSRF-Token', replaceToken)
      .attach('file', tinyPng, 'replacement.webp')
      .expect(201);
    expect(oldAvatar.avatarStorageKey).toBeTruthy();
    await expect(
      storage.openReadStream(oldAvatar.avatarStorageKey!),
    ).rejects.toThrow('Image not found');

    const csrfMissing = await bob.agent
      .post('/users/me/avatar')
      .attach('file', tinyPng, 'profile.png')
      .expect(403);
    expect((csrfMissing.body as { code: string }).code).toBe('FORBIDDEN');

    const removeToken = await csrf(alice.agent);
    const removed = await alice.agent
      .delete('/users/me/avatar')
      .set('X-CSRF-Token', removeToken)
      .expect(200);
    expect((removed.body as { avatarUrl: string | null }).avatarUrl).toBeNull();
    await alice.agent.get(`/users/${alice.username}/avatar`).expect(404);
  });
});
