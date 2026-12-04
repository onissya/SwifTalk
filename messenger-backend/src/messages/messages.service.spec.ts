import { PrismaService } from '../prisma.service';
import { RealtimeService } from '../realtime/realtime.service';
import { MessagesService } from './messages.service';

describe('MessagesService', () => {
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

    await expect(service.createMessage(42, 3, 'hello')).resolves.toBe(message);

    expect(emitNewMessage).toHaveBeenCalledTimes(1);
    expect(emitNewMessage).toHaveBeenCalledWith(3, message);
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

    await expect(service.createMessage(42, 3, 'saved')).resolves.toBe(message);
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

      await expect(service.createMessage(42, 3, content)).resolves.toBe(
        message,
      );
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
