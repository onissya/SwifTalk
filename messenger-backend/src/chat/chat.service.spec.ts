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

describe('ChatService.getOrCreateFavorite', () => {
  it('creates one owner-only favorites chat', async () => {
    const create = jest.fn().mockResolvedValue({ id: 15 });
    const prisma = {
      chat: { findUnique: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn((action: (tx: unknown) => unknown) =>
        action({ chat: { create } }),
      ),
    } as unknown as PrismaService;
    const service = new ChatService(prisma, {} as never);

    await expect(service.getOrCreateFavorite(7)).resolves.toEqual({ id: 15 });
    expect(create).toHaveBeenCalledWith({
      data: {
        name: 'Избранное',
        favoriteOwner: { connect: { id: 7 } },
        participants: { create: [{ user: { connect: { id: 7 } } }] },
      },
      select: { id: true },
    });
  });

  it('returns the existing favorites chat without writing', async () => {
    const transaction = jest.fn();
    const prisma = {
      chat: { findUnique: jest.fn().mockResolvedValue({ id: 15 }) },
      $transaction: transaction,
    } as unknown as PrismaService;
    const service = new ChatService(prisma, {} as never);

    await expect(service.getOrCreateFavorite(7)).resolves.toEqual({ id: 15 });
    expect(transaction).not.toHaveBeenCalled();
  });

  it('recovers a concurrent owner unique-key conflict', async () => {
    const conflict = new Prisma.PrismaClientKnownRequestError('unique', {
      code: 'P2002',
      clientVersion: 'test',
      meta: { target: ['favoriteOwnerId'] },
    });
    const findUnique = jest
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 15 });
    const prisma = {
      chat: { findUnique },
      $transaction: jest.fn().mockRejectedValue(conflict),
    } as unknown as PrismaService;
    const service = new ChatService(prisma, {} as never);

    await expect(service.getOrCreateFavorite(7)).resolves.toEqual({ id: 15 });
  });
});

describe('ChatService.getUserChats', () => {
  const lastMessageAt = new Date('2026-11-30T12:00:00.000Z');
  const lastSeenAt = new Date('2026-11-29T12:00:00.000Z');
  const peer = {
    id: 2,
    username: 'user_two',
    name: 'User Two',
    lastSeenAt,
    avatarStorageKey: null,
  };
  const chatRows = [
    {
      chatId: 10,
      chat: {
        favoriteOwnerId: null,
        createdAt: new Date('2026-11-20T12:00:00.000Z'),
        lastMessageAt,
        participants: [{ user: peer, lastReadMessageId: 8 }],
        messages: [
          { content: 'latest', attachment: null, createdAt: lastMessageAt },
        ],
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
        kind: 'DIRECT',
        peer: {
          id: peer.id,
          username: peer.username,
          name: peer.name,
          avatarUrl: null,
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
            favoriteOwnerId: true,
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
                    avatarStorageKey: true,
                  },
                },
              },
            },
            messages: {
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              take: 1,
              select: {
                content: true,
                attachment: { select: { id: true } },
              },
            },
          },
        },
      },
    });
  });

  it('maps favorites without peer or unread state', async () => {
    const getStatuses = jest.fn().mockResolvedValue(new Map());
    const service = new ChatService(
      {
        chatParticipants: {
          findMany: jest.fn().mockResolvedValue([
            {
              chatId: 11,
              chat: {
                favoriteOwnerId: 1,
                createdAt: new Date('2026-11-30T12:00:00.000Z'),
                lastMessageAt,
                participants: [],
                messages: [
                  {
                    content: 'saved note',
                    attachment: null,
                    createdAt: lastMessageAt,
                  },
                ],
              },
            },
          ]),
        },
        $queryRaw: jest
          .fn()
          .mockResolvedValue([{ chatId: 11, unreadMessages: 0 }]),
      } as unknown as PrismaService,
      { getStatuses } as never,
    );

    await expect(service.getUserChats(1)).resolves.toEqual([
      {
        chatId: 11,
        kind: 'FAVORITES',
        peer: null,
        peerLastReadMessageId: null,
        lastMessage: 'saved note',
        lastMessageAt,
        unreadMessages: 0,
      },
    ]);
    expect(getStatuses).toHaveBeenCalledWith([]);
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
