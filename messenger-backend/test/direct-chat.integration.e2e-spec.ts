import { ConfigService } from '@nestjs/config';
import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../src/prisma.service';
import { ChatService } from '../src/chat/chat.service';
import { assertDedicatedTestDatabaseUrl } from './test-env-guard';

const disposableUrl = process.env.PHASE1_TEST_DATABASE_URL;
if (disposableUrl)
  assertDedicatedTestDatabaseUrl(disposableUrl, 'PHASE1_TEST_DATABASE_URL');
const suite = disposableUrl ? describe : describe.skip;

suite('direct chat uniqueness (disposable database only)', () => {
  let prisma: PrismaService;
  let users: number[] = [];

  beforeAll(async () => {
    prisma = new PrismaService({
      getOrThrow: () => disposableUrl,
    } as unknown as ConfigService);
    await prisma.$connect();
  });

  afterAll(async () => {
    if (users.length) {
      const low = Math.min(...users);
      const high = Math.max(...users);
      const pairKey = `${low}:${high}`;
      const chats = await prisma.chat.findMany({
        where: { directPairKey: pairKey },
        select: { id: true },
      });
      const chatIds = chats.map(({ id }) => id);
      await prisma.messages.deleteMany({ where: { chatId: { in: chatIds } } });
      await prisma.chatParticipants.deleteMany({
        where: { chatId: { in: chatIds } },
      });
      await prisma.chat.deleteMany({ where: { directPairKey: pairKey } });
      await prisma.user.deleteMany({ where: { id: { in: users } } });
    }
    await prisma?.onModuleDestroy();
  });

  it('leaves exactly one chat when requests race in reverse order', async () => {
    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const first = await prisma.user.create({
      data: {
        email: `phase1-${suffix}-a@example.test`,
        username: `p1a${suffix}`,
        password: 'test-only',
      },
    });
    users = [first.id];
    const second = await prisma.user.create({
      data: {
        email: `phase1-${suffix}-b@example.test`,
        username: `p1b${suffix}`,
        password: 'test-only',
      },
    });
    users = [first.id, second.id];
    const service = new ChatService(prisma, {} as never);

    const results = await Promise.allSettled([
      service.createChat(first.id, second.id, 'integration test'),
      service.createChat(second.id, first.id, 'integration test'),
    ]);
    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      results.filter(
        (result) =>
          result.status === 'rejected' &&
          result.reason instanceof BadRequestException,
      ),
    ).toHaveLength(1);
    expect(
      await prisma.chat.count({
        where: {
          directPairKey: `${Math.min(first.id, second.id)}:${Math.max(first.id, second.id)}`,
        },
      }),
    ).toBe(1);
    expect(
      await prisma.chatParticipants.count({ where: { userId: { in: users } } }),
    ).toBe(2);
  });
});
