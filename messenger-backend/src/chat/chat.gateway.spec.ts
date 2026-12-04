import * as jwt from 'jsonwebtoken';
import { ConfigService } from '@nestjs/config';
import { MessagesService } from '../messages/messages.service';
import { RealtimeService } from '../realtime/realtime.service';
import { PresenceService } from '../realtime/presence.service';
import { ChatGateway } from './chat.gateway';
import { ChatService } from './chat.service';
import { Server, Socket } from 'socket.io';

const secret = 'gateway-test-secret';
const origin = 'http://localhost:3000';

describe('ChatGateway', () => {
  const createMessage = jest.fn();
  const isUserInChat = jest.fn();
  const markChatRead = jest.fn();
  const emitUserOnline = jest.fn();
  const emitUserOffline = jest.fn();
  const registerConnection = jest.fn();
  const unregisterConnection = jest.fn();
  const heartbeat = jest.fn();
  const emitNewMessage = jest.fn();
  const emitMessagesRead = jest.fn();
  const emitTyping = jest.fn();
  const emitTypingStop = jest.fn();
  const setServer = jest.fn();
  const messagesService = { createMessage } as unknown as MessagesService;
  const chatService = { isUserInChat, markChatRead } as unknown as ChatService;
  const realtimeService = {
    emitUserOnline,
    emitUserOffline,
    emitNewMessage,
    emitMessagesRead,
    emitTyping,
    emitTypingStop,
    setServer,
  } as unknown as RealtimeService;
  const presenceService = {
    registerConnection,
    unregisterConnection,
    heartbeat,
  } as unknown as PresenceService;
  const configService = {
    getOrThrow: (key: string) => (key === 'JWT_SECRET' ? secret : origin),
  } as unknown as ConfigService;

  let gateway: ChatGateway;

  beforeEach(() => {
    jest.clearAllMocks();
    registerConnection.mockResolvedValue(undefined);
    unregisterConnection.mockResolvedValue(undefined);
    heartbeat.mockResolvedValue(undefined);
    gateway = new ChatGateway(
      messagesService,
      chatService,
      realtimeService,
      presenceService,
      configService,
    );
  });

  it('authenticates a connection from the HttpOnly session cookie', () => {
    let middleware:
      | ((socket: Socket, next: (error?: Error) => void) => void)
      | undefined;
    const server = {
      use: (handler: typeof middleware) => {
        middleware = handler;
      },
    } as unknown as Server;
    gateway.afterInit(server);
    const socket = {
      data: {},
      handshake: {
        headers: {
          cookie: `swifttalk_session=${jwt.sign({ sub: 42 }, secret, { expiresIn: '1h' })}`,
          origin,
        },
      },
    } as unknown as Socket;
    const next = jest.fn();

    middleware?.(socket, next);

    expect(socket.data).toMatchObject({ userId: 42 });
    expect(typeof (socket.data as { expiresAtMs?: unknown }).expiresAtMs).toBe(
      'number',
    );
    expect(next).toHaveBeenCalledWith();
  });

  it('rejects invalid connection credentials with a generic connect error', () => {
    let middleware:
      | ((socket: Socket, next: (error?: Error) => void) => void)
      | undefined;
    gateway.afterInit({
      use: (handler: typeof middleware) => {
        middleware = handler;
      },
    } as unknown as Server);
    const socket = {
      data: {},
      handshake: { headers: { cookie: 'swifttalk_session=bad', origin } },
    } as unknown as Socket;
    const next = jest.fn();

    middleware?.(socket, next);

    const call = next.mock.calls.at(0) as
      | [Error & { data?: unknown }]
      | undefined;
    const error = call?.[0];
    if (!error) throw new Error('Expected the Socket.IO middleware to reject.');
    expect(error.message).toBe('Unauthorized');
    expect(error.data).toEqual({ code: 'UNAUTHORIZED' });
    expect(error.message).not.toContain('bad');
  });

  it('registers an authenticated socket and removes its lease at JWT expiry', async () => {
    jest.useFakeTimers();
    const disconnect = jest.fn();
    const join = jest.fn();
    const client = {
      id: 'socket-1',
      data: { userId: 42, expiresAtMs: Date.now() + 1000 },
      connected: true,
      join,
      disconnect,
    } as unknown as Parameters<ChatGateway['handleConnection']>[0];

    await gateway.handleConnection(client);
    expect(join).toHaveBeenCalledWith('user_42');
    expect(registerConnection).toHaveBeenCalledWith(42, 'socket-1');
    jest.advanceTimersByTime(1000);
    expect(disconnect).toHaveBeenCalledWith(true);
    await gateway.handleDisconnect(client);
    expect(unregisterConnection).toHaveBeenCalledWith(42, 'socket-1');
    expect(emitUserOnline).not.toHaveBeenCalled();
    expect(emitUserOffline).not.toHaveBeenCalled();
    jest.useRealTimers();
  });

  it('ignores heartbeat payloads and throttles rapid socket heartbeats', async () => {
    const client = {
      id: 'socket-2',
      data: { userId: 42, presenceLastHeartbeatAt: Date.now() - 11_000 },
    } as unknown as Parameters<ChatGateway['heartbeat']>[0];

    await gateway.heartbeat(client);
    await gateway.heartbeat(client);

    expect(heartbeat).toHaveBeenCalledTimes(1);
    expect(heartbeat).toHaveBeenCalledWith(42, 'socket-2');
  });

  it('leaves only the calling socket from a chat room', async () => {
    const leave = jest.fn();
    const ack = jest.fn();

    await gateway.leave(
      { id: 'socket-3', data: { userId: 42 }, leave } as never,
      { chatId: 8 },
      ack,
    );

    expect(leave).toHaveBeenCalledWith('chat_8');
    expect(ack).toHaveBeenCalledWith({ ok: true, chatId: 8 });
  });

  it('keeps an authenticated socket connected when Redis presence fails', async () => {
    const disconnect = jest.fn();
    registerConnection.mockRejectedValueOnce(new Error('redis unavailable'));
    const client = {
      id: 'socket-4',
      data: { userId: 42 },
      connected: true,
      join: jest.fn(),
      disconnect,
    } as unknown as Parameters<ChatGateway['handleConnection']>[0];

    await gateway.handleConnection(client);

    expect(disconnect).not.toHaveBeenCalled();
  });

  it('acknowledges a membership denial without disconnecting the socket', async () => {
    const disconnect = jest.fn();
    const ack = jest.fn();
    isUserInChat.mockResolvedValue(false);

    await gateway.join(
      { data: { userId: 42 }, disconnect } as never,
      { chatId: 8 },
      ack,
    );

    expect(ack).toHaveBeenCalledTimes(1);
    expect(ack).toHaveBeenCalledWith({
      ok: false,
      error: { code: 'FORBIDDEN', message: 'Forbidden' },
    });
    expect(disconnect).not.toHaveBeenCalled();
  });

  it('delegates message creation and acknowledges its persisted result once', async () => {
    const client = { data: { userId: 42 } };
    const message = { id: 7, content: 'hello' };
    const ack = jest.fn();
    isUserInChat.mockResolvedValue(true);
    createMessage.mockResolvedValue(message);

    await gateway.send(client as never, { chatId: 3, content: 'hello' }, ack);

    expect(createMessage).toHaveBeenCalledWith(42, 3, 'hello');
    expect(ack).toHaveBeenCalledTimes(1);
    expect(ack).toHaveBeenCalledWith({ ok: true, message });
    expect(emitNewMessage).not.toHaveBeenCalled();
  });

  it('returns a safe error acknowledgement when message creation fails', async () => {
    const ack = jest.fn();
    isUserInChat.mockResolvedValue(true);
    createMessage.mockRejectedValue(new Error('database password secret'));

    await gateway.send(
      { data: { userId: 42 } } as never,
      { chatId: 3, content: 'hello' },
      ack,
    );

    expect(ack).toHaveBeenCalledTimes(1);
    expect(ack).toHaveBeenCalledWith({
      ok: false,
      error: { code: 'INTERNAL_SERVER_ERROR', message: 'Request failed' },
    });
  });

  it('acknowledges and broadcasts the persisted read marker', async () => {
    const ack = jest.fn();
    isUserInChat.mockResolvedValue(true);
    markChatRead.mockResolvedValue({ lastReadMessageId: 15 });

    await gateway.read(
      { data: { userId: 42 } } as never,
      { chatId: 3, lastMessageId: 10 },
      ack,
    );

    expect(emitMessagesRead).toHaveBeenCalledWith(3, 42, 15);
    expect(ack).toHaveBeenCalledWith({
      ok: true,
      chatId: 3,
      lastReadMessageId: 15,
    });
  });

  it('rejects typing for a non-member without disconnecting the socket', async () => {
    const disconnect = jest.fn();
    isUserInChat.mockResolvedValue(false);

    await gateway.typingStart(
      {
        id: 'socket-typing-1',
        data: { userId: 42 },
        rooms: new Set(['socket-typing-1', 'chat_3']),
        disconnect,
      } as never,
      { chatId: 3 },
    );

    expect(emitTyping).not.toHaveBeenCalled();
    expect(disconnect).not.toHaveBeenCalled();
  });

  it('rejects typing before the socket joins the chat room', async () => {
    const disconnect = jest.fn();
    isUserInChat.mockResolvedValue(true);

    await gateway.typingStart(
      {
        id: 'socket-typing-2',
        data: { userId: 42 },
        rooms: new Set(['socket-typing-2']),
        disconnect,
      } as never,
      { chatId: 3 },
    );

    expect(emitTyping).not.toHaveBeenCalled();
    expect(disconnect).not.toHaveBeenCalled();
  });

  it('throttles typing start once per socket and chat each second', async () => {
    jest.useFakeTimers();
    const client = {
      id: 'socket-typing-3',
      data: { userId: 42 },
      rooms: new Set(['socket-typing-3', 'chat_3']),
    } as never;
    isUserInChat.mockResolvedValue(true);

    await gateway.typingStart(client, { chatId: 3 });
    await jest.advanceTimersByTimeAsync(500);
    await gateway.typingStart(client, { chatId: 3 });
    expect(emitTyping).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(500);
    await gateway.typingStart(client, { chatId: 3 });
    expect(emitTyping).toHaveBeenCalledTimes(2);
    expect(emitTyping).toHaveBeenLastCalledWith(3, 42);
    jest.useRealTimers();
  });

  it('accepts typing stop immediately and only stops an active typing state', async () => {
    const client = {
      id: 'socket-typing-4',
      data: { userId: 42 },
      rooms: new Set(['socket-typing-4', 'chat_3']),
    } as never;
    isUserInChat.mockResolvedValue(true);

    await gateway.typingStart(client, { chatId: 3 });
    await gateway.typingStop(client, { chatId: 3 });
    await gateway.typingStop(client, { chatId: 3 });

    expect(emitTyping).toHaveBeenCalledTimes(1);
    expect(emitTypingStop).toHaveBeenCalledTimes(1);
    expect(emitTypingStop).toHaveBeenCalledWith(3, 42);
  });

  it('does not broadcast a typing start after a concurrent stop', async () => {
    const client = {
      id: 'socket-typing-stop-race',
      data: { userId: 42 },
      rooms: new Set(['socket-typing-stop-race', 'chat_3']),
    } as never;
    let resolveStartMembership!: (isMember: boolean) => void;
    isUserInChat
      .mockReturnValueOnce(
        new Promise<boolean>((resolve) => {
          resolveStartMembership = resolve;
        }),
      )
      .mockResolvedValueOnce(true);

    const pendingStart = gateway.typingStart(client, { chatId: 3 });
    await gateway.typingStop(client, { chatId: 3 });
    resolveStartMembership(true);
    await pendingStart;

    expect(emitTyping).not.toHaveBeenCalled();
    expect(emitTypingStop).not.toHaveBeenCalled();
  });

  it('does not broadcast a typing start after leaving the chat', async () => {
    const rooms = new Set(['socket-typing-leave-race', 'chat_3']);
    const client = {
      id: 'socket-typing-leave-race',
      data: { userId: 42 },
      rooms,
      leave: jest.fn((room: string) => {
        rooms.delete(room);
        return Promise.resolve();
      }),
    } as never;
    let resolveStartMembership!: (isMember: boolean) => void;
    isUserInChat.mockReturnValueOnce(
      new Promise<boolean>((resolve) => {
        resolveStartMembership = resolve;
      }),
    );

    const pendingStart = gateway.typingStart(client, { chatId: 3 });
    await gateway.leave(client, { chatId: 3 }, jest.fn());
    resolveStartMembership(true);
    await pendingStart;

    expect(emitTyping).not.toHaveBeenCalled();
    expect(rooms.has('chat_3')).toBe(false);
  });

  it('clears a failed typing membership check so a later start can retry', async () => {
    const client = {
      id: 'socket-typing-retry',
      data: { userId: 42 },
      rooms: new Set(['socket-typing-retry', 'chat_3']),
    } as never;
    isUserInChat
      .mockRejectedValueOnce(new Error('Database unavailable'))
      .mockResolvedValueOnce(true);

    await expect(gateway.typingStart(client, { chatId: 3 })).rejects.toThrow(
      'Database unavailable',
    );
    await gateway.typingStart(client, { chatId: 3 });

    expect(emitTyping).toHaveBeenCalledTimes(1);
    await gateway.handleDisconnect(client);
  });

  it('clears active typing when the socket disconnects', async () => {
    const client = {
      id: 'socket-typing-disconnect',
      data: { userId: 42 },
      rooms: new Set(['socket-typing-disconnect', 'chat_3']),
    } as never;
    isUserInChat.mockResolvedValue(true);

    await gateway.typingStart(client, { chatId: 3 });
    await gateway.handleDisconnect(client);

    expect(emitTypingStop).toHaveBeenCalledWith(3, 42);
  });

  it('expires server typing state after five seconds without refresh', async () => {
    jest.useFakeTimers();
    const client = {
      id: 'socket-typing-expiry',
      data: { userId: 42 },
      rooms: new Set(['socket-typing-expiry', 'chat_3']),
    } as never;
    isUserInChat.mockResolvedValue(true);

    await gateway.typingStart(client, { chatId: 3 });
    await jest.advanceTimersByTimeAsync(5_000);

    expect(emitTypingStop).toHaveBeenCalledWith(3, 42);
    jest.useRealTimers();
  });
});
