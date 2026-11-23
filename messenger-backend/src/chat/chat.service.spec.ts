import { BadRequestException } from '@nestjs/common';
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
    const service = new ChatService(prisma);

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
    const service = new ChatService(prisma);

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
    const service = new ChatService({
      chat: { create: chatCreate },
    } as unknown as PrismaService);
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
      const service = new ChatService(prisma);
      await expect(service.createChat(4, 9, 'direct')).rejects.toThrow(
        'Chat already exists',
      );
    },
  );
});
