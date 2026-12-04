import { RealtimeService } from './realtime.service';
import { Server } from 'socket.io';

describe('RealtimeService', () => {
  it('disconnects every socket in only the requested user room', () => {
    const disconnectSockets = jest.fn();
    const inRoom = jest.fn().mockReturnValue({ disconnectSockets });
    const service = new RealtimeService();
    service.setServer({ in: inRoom } as unknown as Server);

    service.disconnectUser(42);

    expect(inRoom).toHaveBeenCalledWith('user_42');
    expect(disconnectSockets).toHaveBeenCalledWith(true);
  });

  it('allows logout before a Socket.IO server has initialized', () => {
    expect(() => new RealtimeService().disconnectUser(42)).not.toThrow();
  });

  it('broadcasts the persisted read marker', () => {
    const emit = jest.fn();
    const to = jest.fn().mockReturnValue({ emit });
    const service = new RealtimeService();
    service.setServer({ to } as unknown as Server);

    service.emitMessagesRead(7, 42, 101);

    expect(to).toHaveBeenCalledWith('chat_7');
    expect(emit).toHaveBeenCalledWith('messages_read', {
      chatId: 7,
      userId: 42,
      lastReadMessageId: 101,
    });
  });

  it('sends presence transitions only to the supplied peer user rooms', () => {
    const emit = jest.fn();
    const to = jest.fn().mockReturnValue({ emit });
    const service = new RealtimeService();
    service.setServer({ to } as unknown as Server);

    service.emitUserOnline(42, [7, 8]);
    service.emitUserOffline(42, '2026-12-03T12:00:00.000Z', [7, 8]);

    expect(to.mock.calls).toEqual([
      ['user_7'],
      ['user_8'],
      ['user_7'],
      ['user_8'],
    ]);
    expect(emit.mock.calls).toEqual([
      ['user_online', { userId: 42 }],
      ['user_online', { userId: 42 }],
      ['user_offline', { userId: 42, lastSeenAt: '2026-12-03T12:00:00.000Z' }],
      ['user_offline', { userId: 42, lastSeenAt: '2026-12-03T12:00:00.000Z' }],
    ]);
  });

  it('broadcasts typing without drafts and excludes all sender sockets', () => {
    const emit = jest.fn();
    const except = jest.fn().mockReturnValue({ emit });
    const to = jest.fn().mockReturnValue({ except });
    const service = new RealtimeService();
    service.setServer({ to } as unknown as Server);

    service.emitTyping(9, 42);
    service.emitTypingStop(9, 42);

    expect(to).toHaveBeenCalledTimes(2);
    expect(to).toHaveBeenNthCalledWith(1, 'chat_9');
    expect(to).toHaveBeenNthCalledWith(2, 'chat_9');
    expect(except).toHaveBeenNthCalledWith(1, 'user_42');
    expect(except).toHaveBeenNthCalledWith(2, 'user_42');
    expect(emit).toHaveBeenNthCalledWith(1, 'typing_start', {
      chatId: 9,
      userId: 42,
    });
    expect(emit).toHaveBeenNthCalledWith(2, 'typing_stop', {
      chatId: 9,
      userId: 42,
    });
    expect(emit.mock.calls.flat().join(' ')).not.toContain('draft');
  });

  it('sends message notifications only to recipient user rooms', () => {
    const emit = jest.fn();
    const to = jest.fn().mockReturnValue({ emit });
    const service = new RealtimeService();
    service.setServer({ to } as unknown as Server);
    const notification = {
      chatId: 3,
      messageId: 7,
      senderId: 42,
      preview: 'hello',
      createdAt: '2026-12-04T10:00:00.000Z',
    };

    service.emitMessageNotification([99, 100], notification);

    expect(to.mock.calls).toEqual([['user_99'], ['user_100']]);
    expect(emit.mock.calls).toEqual([
      ['message_notification', notification],
      ['message_notification', notification],
    ]);
  });
});
