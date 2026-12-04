import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { ChatService } from './chat.service';

describe('ChatService.markChatRead', () => {
  it('rejects a message from another chat', async () => {
    const updateMany = jest.fn();
    const prisma = {
      chatParticipants: {
        findUnique: jest.fn().mockResolvedValue({ userId: 1, chatId: 2 }),
        updateMany,
      },
      messages: {
        findUnique: jest.fn().mockResolvedValue({ chatId: 99 }),
      },
    } as unknown as PrismaService;
    const service = new ChatService(prisma, {} as never);

    await expect(service.markChatRead(1, 2, 10)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('updates only when the read marker moves forward', async () => {
    const participant = { userId: 1, chatId: 2, lastReadMessageId: 10 };
    const updateMany = jest.fn().mockResolvedValue({ count: 0 });
    const prisma = {
      chatParticipants: {
        findUnique: jest.fn().mockResolvedValue(participant),
        updateMany,
        findUniqueOrThrow: jest.fn().mockResolvedValue(participant),
      },
      messages: {
        findUnique: jest.fn().mockResolvedValue({ chatId: 2 }),
      },
    } as unknown as PrismaService;
    const service = new ChatService(prisma, {} as never);

    await expect(service.markChatRead(1, 2, 5)).resolves.toBe(participant);
    expect(updateMany).toHaveBeenCalledWith({
      where: {
        userId: 1,
        chatId: 2,
        OR: [{ lastReadMessageId: null }, { lastReadMessageId: { lt: 5 } }],
      },
      data: { lastReadMessageId: 5 },
    });
  });
});

describe('ChatService.createChat', () => {
  it('rejects creating a self chat before database writes', async () => {
    const chatCreate = jest.fn();
    const service = new ChatService(
      {
        chat: { create: chatCreate },
      } as unknown as PrismaService,
      {} as never,
    );
    await expect(service.createChat(4, 4, 'self')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(chatCreate).not.toHaveBeenCalled();
  });

  it.each([['directPairKey'], 'Chat_directPairKey_key', undefined])(
    'maps a direct pair unique conflict to the existing duplicate response',
    async (target) => {
      const conflict = new Prisma.PrismaClientKnownRequestError(
        target === undefined
          ? 'unique constraint Chat_directPairKey_key'
          : 'unique',
        {
          code: 'P2002',
          clientVersion: 'test',
          meta: target === undefined ? undefined : { target },
        },
      );
      const prisma = {
        user: { findUnique: jest.fn().mockResolvedValue({ id: 9 }) },
        chat: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockRejectedValue(conflict),
        },
      } as unknown as PrismaService;
      const service = new ChatService(prisma, {} as never);
      await expect(service.createChat(4, 9, 'direct')).rejects.toThrow(
        'Chat already exists',
      );
    },
  );
});

describe('ChatService.getUserChats', () => {
  const lastMessageAt = new Date('2026-11-30T12:00:00.000Z');
  const lastSeenAt = new Date('2026-11-29T12:00:00.000Z');
  const peer = {
    id: 2,
    username: 'user_two',
    name: 'User Two',
    lastSeenAt,
  };
  const chatRows = [
    {
      chatId: 10,
      chat: {
        createdAt: new Date('2026-11-20T12:00:00.000Z'),
        lastMessageAt,
        participants: [{ user: peer, lastReadMessageId: 8 }],
        messages: [{ content: 'latest', createdAt: lastMessageAt }],
      },
    },
  ];

  function createService() {
    const findMany = jest.fn().mockResolvedValue(chatRows);
    const prisma = {
      chatParticipants: { findMany },
      $queryRaw: jest
        .fn()
        .mockResolvedValue([{ chatId: 10, unreadMessages: 3 }]),
    } as unknown as PrismaService;

    const presence = {
      getStatuses: jest
        .fn()
        .mockResolvedValue(new Map([[2, { status: 'online', lastSeenAt }]])),
    };
    return { service: new ChatService(prisma, presence as never), findMany };
  }

  it('returns_peer_metadata_and_latest_message_time', async () => {
    const { service } = createService();

    await expect(service.getUserChats(1)).resolves.toEqual([
      {
        chatId: 10,
        peer: {
          id: peer.id,
          username: peer.username,
          name: peer.name,
          presence: { status: 'online', lastSeenAt: lastSeenAt.toISOString() },
        },
        peerLastReadMessageId: 8,
        lastMessage: 'latest',
        lastMessageAt,
        unreadMessages: 3,
      },
    ]);
  });

  it('sorts_chats_by_activity_with_empty_chats_last', async () => {
    const { service, findMany } = createService();
    await service.getUserChats(1);

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [
          { chat: { lastMessageAt: { sort: 'desc', nulls: 'last' } } },
          { chat: { createdAt: 'desc' } },
        ],
      }),
    );
  });

  it('lists_only_current_users_chats', async () => {
    const { service, findMany } = createService();
    await service.getUserChats(1);

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 1 } }),
    );
  });

  it('returns_only_peer_public_fields', async () => {
    const { service, findMany } = createService();
    await service.getUserChats(1);

    expect(findMany).toHaveBeenCalledWith({
      where: { userId: 1 },
      orderBy: [
        { chat: { lastMessageAt: { sort: 'desc', nulls: 'last' } } },
        { chat: { createdAt: 'desc' } },
      ],
      select: {
        chatId: true,
        chat: {
          select: {
            createdAt: true,
            lastMessageAt: true,
            participants: {
              where: { userId: { not: 1 } },
              select: {
                lastReadMessageId: true,
                user: {
                  select: {
                    id: true,
                    username: true,
                    name: true,
                    lastSeenAt: true,
                  },
                },
              },
            },
            messages: {
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              take: 1,
              select: { content: true },
            },
          },
        },
      },
    });
  });

  it('rejects_read_by_non_participant', async () => {
    const messageFindUnique = jest.fn();
    const updateMany = jest.fn();
    const prisma = {
      chatParticipants: {
        findUnique: jest.fn().mockResolvedValue(null),
        updateMany,
      },
      messages: { findUnique: messageFindUnique },
    } as unknown as PrismaService;
    const service = new ChatService(prisma, {} as never);

    await expect(service.markChatRead(1, 10, 20)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(messageFindUnique).not.toHaveBeenCalled();
    expect(updateMany).not.toHaveBeenCalled();
  });
});
