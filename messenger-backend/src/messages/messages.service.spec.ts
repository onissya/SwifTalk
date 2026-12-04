import { PrismaService } from '../prisma.service';
import { RealtimeService } from '../realtime/realtime.service';
import { MessagesService } from './messages.service';

describe('MessagesService', () => {
  it('persists an image message and emits only safe attachment metadata', async () => {
    const file = { path: '/tmp/request.tmp', size: 3 } as Express.Multer.File;
    const attachment = {
      id: 12,
      mimeType: 'image/png',
      sizeBytes: 3,
    };
    const message = {
      id: 7,
      chatId: 3,
      senderId: 42,
      content: '',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      attachment,
    };
    const transaction = {
      chatParticipants: {
        findMany: jest.fn().mockResolvedValue([{ userId: 42 }, { userId: 99 }]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      messages: { create: jest.fn().mockResolvedValue(message) },
      chat: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    const prisma = {
      chat: {
        findUnique: jest.fn().mockResolvedValue({
          participants: [{ userId: 42 }, { userId: 99 }],
        }),
      },
      $transaction: jest.fn((callback: (tx: typeof transaction) => unknown) =>
        callback(transaction),
      ),
    } as unknown as PrismaService;
    const emitNewMessage = jest.fn();
    const emitMessageNotification = jest.fn();
    const storage = {
      validate: jest.fn().mockResolvedValue({
        temporaryPath: file.path,
        sizeBytes: 3,
        mimeType: 'image/png',
        extension: 'png',
      }),
      store: jest
        .fn()
        .mockResolvedValue('123e4567-e89b-42d3-a456-426614174000.png'),
      removeRequestFiles: jest.fn(),
    };
    const service = new MessagesService(
      prisma,
      { emitNewMessage, emitMessageNotification } as never,
      storage as never,
    );

    const result = await service.createImageMessage(42, 3, file);
    expect(result).toEqual(message);
    expect(transaction.messages.create).toHaveBeenCalledWith({
      data: {
        content: '',
        chatId: 3,
        senderId: 42,
        attachment: {
          create: {
            storageKey: '123e4567-e89b-42d3-a456-426614174000.png',
            mimeType: 'image/png',
            sizeBytes: 3,
          },
        },
      },
      include: {
        attachment: { select: { id: true, mimeType: true, sizeBytes: true } },
      },
    });
    expect(emitNewMessage).toHaveBeenCalledWith(3, message);
    expect(emitMessageNotification).toHaveBeenCalledWith([99], {
      chatId: 3,
      messageId: 7,
      senderId: 42,
      preview: 'Фото',
      createdAt: message.createdAt.toISOString(),
    });
    expect(JSON.stringify(result)).not.toContain('storageKey');
  });

  it('cleans only the request file when image message persistence fails', async () => {
    const failure = new Error('database failure');
    const file = { path: '/tmp/request.tmp', size: 3 } as Express.Multer.File;
    const storage = {
      validate: jest.fn().mockResolvedValue({
        temporaryPath: file.path,
        sizeBytes: 3,
        mimeType: 'image/jpeg',
        extension: 'jpg',
      }),
      store: jest
        .fn()
        .mockResolvedValue('123e4567-e89b-42d3-a456-426614174000.jpg'),
      removeRequestFiles: jest.fn(),
    };
    const prisma = {
      chat: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ participants: [{ userId: 42 }] }),
      },
      $transaction: jest.fn().mockRejectedValue(failure),
    } as unknown as PrismaService;
    const service = new MessagesService(
      prisma,
      { emitNewMessage: jest.fn() } as never,
      storage as never,
    );

    await expect(service.createImageMessage(42, 3, file)).rejects.toBe(failure);
    expect(storage.removeRequestFiles).toHaveBeenCalledWith(
      file.path,
      '123e4567-e89b-42d3-a456-426614174000.jpg',
    );
  });

  it('rejects an image upload before validating the file for a non-member', async () => {
    const storage = { validate: jest.fn() };
    const prisma = {
      chat: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ participants: [{ userId: 99 }] }),
      },
    } as unknown as PrismaService;
    const service = new MessagesService(prisma, {} as never, storage as never);

    await expect(
      service.createImageMessage(42, 3, {} as Express.Multer.File),
    ).rejects.toThrow('You are not in this chat');
    expect(storage.validate).not.toHaveBeenCalled();
  });

  it('denies_history_to_non_participants', async () => {
    const findMany = jest.fn();
    const prisma = {
      chat: {
        findUnique: jest.fn().mockResolvedValue({
          id: 3,
          participants: [{ userId: 42 }],
        }),
      },
      messages: { findMany },
    } as unknown as PrismaService;
    const service = new MessagesService(prisma, {
      emitNewMessage: jest.fn(),
    } as never);

    await expect(service.getChatMessages(99, 3)).rejects.toThrow(
      'You are not in this chat',
    );
    expect(findMany).not.toHaveBeenCalled();
  });

  it('emits one realtime event after creating a message', async () => {
    const message = {
      id: 7,
      chatId: 3,
      senderId: 42,
      content: 'hello',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    };
    const emitNewMessage = jest.fn();
    const emitMessageNotification = jest.fn();
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const transaction = {
      messages: {
        create: jest.fn().mockResolvedValue(message),
      },
      chatParticipants: {
        findMany: jest.fn().mockResolvedValue([{ userId: 42 }, { userId: 99 }]),
        updateMany,
      },
      chat: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    const prisma = {
      chat: {
        findUnique: jest.fn().mockResolvedValue({
          id: 3,
          participants: [{ userId: 42 }],
        }),
      },
      $transaction: jest
        .fn()
        .mockImplementation((callback: (tx: typeof transaction) => unknown) =>
          callback(transaction),
        ),
    } as unknown as PrismaService;
    const realtime = {
      emitNewMessage,
      emitMessageNotification,
    } as unknown as RealtimeService;
    const service = new MessagesService(prisma, realtime);

    const safeMessage = { ...message, attachment: null };
    await expect(service.createMessage(42, 3, 'hello')).resolves.toEqual(
      safeMessage,
    );

    expect(emitNewMessage).toHaveBeenCalledTimes(1);
    expect(emitNewMessage).toHaveBeenCalledWith(3, safeMessage);
    expect(emitMessageNotification).toHaveBeenCalledWith([99], {
      chatId: 3,
      messageId: 7,
      senderId: 42,
      preview: 'hello',
      createdAt: message.createdAt.toISOString(),
    });
    expect(updateMany).toHaveBeenCalledWith({
      where: {
        userId: 42,
        chatId: 3,
        OR: [{ lastReadMessageId: null }, { lastReadMessageId: { lt: 7 } }],
      },
      data: { lastReadMessageId: 7 },
    });
    expect(transaction.chat.updateMany).toHaveBeenCalledWith({
      where: {
        id: 3,
        OR: [
          { lastMessageAt: null },
          { lastMessageAt: { lt: message.createdAt } },
        ],
      },
      data: { lastMessageAt: message.createdAt },
    });
  });

  it('does not emit a message when the transaction fails', async () => {
    const emitNewMessage = jest.fn();
    const failure = new Error('transaction failed');
    const prisma = {
      chat: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: 3, participants: [{ userId: 42 }] }),
      },
      $transaction: jest.fn().mockRejectedValue(failure),
    } as unknown as PrismaService;
    const service = new MessagesService(prisma, {
      emitNewMessage,
      emitMessageNotification: jest.fn(),
    } as unknown as RealtimeService);
    await expect(service.createMessage(42, 3, 'hello')).rejects.toBe(failure);
    expect(emitNewMessage).not.toHaveBeenCalled();
  });

  it('keeps a committed message successful when notification emission fails', async () => {
    const message = {
      id: 8,
      chatId: 3,
      senderId: 42,
      content: 'saved',
      createdAt: new Date(),
    };
    const transaction = {
      chatParticipants: {
        findMany: jest.fn().mockResolvedValue([{ userId: 99 }]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      messages: { create: jest.fn().mockResolvedValue(message) },
      chat: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    const emitMessageNotification = jest.fn(() => {
      throw new Error('offline');
    });
    const prisma = {
      chat: {
        findUnique: jest.fn().mockResolvedValue({
          id: 3,
          participants: [{ userId: 42 }, { userId: 99 }],
        }),
      },
      $transaction: jest.fn((callback: (tx: typeof transaction) => unknown) =>
        callback(transaction),
      ),
    } as unknown as PrismaService;
    const service = new MessagesService(prisma, {
      emitNewMessage: jest.fn(),
      emitMessageNotification,
    } as never);

    await expect(service.createMessage(42, 3, 'saved')).resolves.toEqual({
      ...message,
      attachment: null,
    });
    expect(emitMessageNotification).toHaveBeenCalledTimes(1);
  });

  it('truncates notification previews by Unicode code point', async () => {
    const content = '👨‍👩‍👧‍👦'.repeat(25);
    const message = {
      id: 9,
      chatId: 3,
      senderId: 42,
      content,
      createdAt: new Date(),
    };
    const transaction = {
      chatParticipants: {
        findMany: jest.fn().mockResolvedValue([{ userId: 42 }, { userId: 99 }]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      messages: { create: jest.fn().mockResolvedValue(message) },
      chat: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    const prisma = {
      chat: {
        findUnique: jest.fn().mockResolvedValue({
          id: 3,
          participants: [{ userId: 42 }, { userId: 99 }],
        }),
      },
      $transaction: jest.fn((callback: (tx: typeof transaction) => unknown) =>
        callback(transaction),
      ),
    } as unknown as PrismaService;
    const notifications: Array<{ preview: string }> = [];
    const emitMessageNotification = jest.fn(
      (_recipients: number[], notification: { preview: string }) =>
        notifications.push(notification),
    );
    const service = new MessagesService(prisma, {
      emitNewMessage: jest.fn(),
      emitMessageNotification,
    } as never);

    await service.createMessage(42, 3, content);
    expect(Array.from(notifications[0].preview)).toHaveLength(80);
  });

  it('does not send a notification for a single-owner favorites chat', async () => {
    const message = {
      id: 10,
      chatId: 3,
      senderId: 42,
      content: 'saved',
      createdAt: new Date(),
    };
    const transaction = {
      chatParticipants: {
        findMany: jest.fn().mockResolvedValue([{ userId: 42 }]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      messages: { create: jest.fn().mockResolvedValue(message) },
      chat: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    const prisma = {
      chat: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: 3, participants: [{ userId: 42 }] }),
      },
      $transaction: jest.fn((callback: (tx: typeof transaction) => unknown) =>
        callback(transaction),
      ),
    } as unknown as PrismaService;
    const emitMessageNotification = jest.fn();
    const service = new MessagesService(prisma, {
      emitNewMessage: jest.fn(),
      emitMessageNotification,
    } as never);

    await service.createMessage(42, 3, 'saved');
    expect(emitMessageNotification).not.toHaveBeenCalled();
  });

  it.each(['👍🏽', '👨‍👩‍👧‍👦', '<script>alert(1)</script>'])(
    'persists Unicode and HTML-like message content unchanged: %s',
    async (content) => {
      const message = {
        id: 11,
        chatId: 3,
        senderId: 42,
        content,
        createdAt: new Date(),
      };
      const create = jest.fn().mockResolvedValue(message);
      const transaction = {
        chatParticipants: {
          findMany: jest.fn().mockResolvedValue([{ userId: 42 }]),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        messages: { create },
        chat: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      };
      const prisma = {
        chat: {
          findUnique: jest
            .fn()
            .mockResolvedValue({ id: 3, participants: [{ userId: 42 }] }),
        },
        $transaction: jest.fn((callback: (tx: typeof transaction) => unknown) =>
          callback(transaction),
        ),
      } as unknown as PrismaService;
      const service = new MessagesService(prisma, {
        emitNewMessage: jest.fn(),
      } as never);

      await expect(service.createMessage(42, 3, content)).resolves.toEqual({
        ...message,
        attachment: null,
      });
      expect(create).toHaveBeenCalledWith({
        data: { content, chatId: 3, senderId: 42 },
      });
    },
  );

  it('rejects cursors outside the requested chat and caps pages at 100', async () => {
    const findMany = jest.fn();
    const prisma = {
      chat: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ participants: [{ userId: 5 }] }),
      },
      messages: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany,
      },
    } as unknown as PrismaService;
    const service = new MessagesService(prisma, {
      emitNewMessage: jest.fn(),
    } as never);
    await expect(service.getChatMessages(5, 1, 150, 9)).rejects.toThrow(
      'Invalid message cursor',
    );
    expect(findMany).not.toHaveBeenCalled();
  });

  it('uses deterministic timestamp and id ordering with a bounded page size', async () => {
    const cursorDate = new Date('2026-01-01T00:00:00.000Z');
    const findMany = jest.fn().mockResolvedValue([]);
    const prisma = {
      chat: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ participants: [{ userId: 5 }] }),
      },
      messages: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 9, createdAt: cursorDate }),
        findMany,
      },
    } as unknown as PrismaService;
    const service = new MessagesService(prisma, {
      emitNewMessage: jest.fn(),
    } as never);
    await service.getChatMessages(5, 1, 150, 9);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        take: 100,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        where: {
          chatId: 1,
          OR: [
            { createdAt: { lt: cursorDate } },
            { createdAt: cursorDate, id: { lt: 9 } },
          ],
        },
      }),
    );
  });
});
