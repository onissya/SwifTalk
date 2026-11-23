import * as jwt from 'jsonwebtoken';
import { MessagesService } from '../messages/messages.service';
import { RealtimeService } from '../realtime/realtime.service';
import { ChatGateway } from './chat.gateway';
import { ChatService } from './chat.service';
import { ConfigService } from '@nestjs/config';

describe('ChatGateway', () => {
  const originalSecret = process.env.JWT_SECRET;
  const createMessage = jest.fn();
  const isUserInChat = jest.fn();
  const emitUserOnline = jest.fn();
  const emitNewMessage = jest.fn();
  const messagesService = {
    createMessage,
  } as unknown as MessagesService;
  const chatService = {
    isUserInChat,
  } as unknown as ChatService;
  const realtimeService = {
    emitUserOnline,
    emitNewMessage,
  } as unknown as RealtimeService;
  const configService = {
    getOrThrow: () => 'test-secret',
  } as unknown as ConfigService;

  let gateway: ChatGateway;

  beforeEach(() => {
    process.env.JWT_SECRET = 'test-secret';
    jest.clearAllMocks();
    gateway = new ChatGateway(
      messagesService,
      chatService,
      realtimeService,
      configService,
    );
  });

  afterAll(() => {
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  });

  it('uses the JWT sub claim as the connected user id', () => {
    const client = {
      id: 'socket-1',
      data: {},
      handshake: {
        auth: {
          token: jwt.sign(
            { sub: 42, username: 'alice' },
            process.env.JWT_SECRET!,
          ),
        },
      },
      disconnect: jest.fn(),
    } as unknown as Parameters<ChatGateway['handleConnection']>[0];

    gateway.handleConnection(client);

    expect(client.data.userId).toBe(42);
    expect(emitUserOnline).toHaveBeenCalledWith(42);
  });

  it('delegates message creation without emitting a duplicate event', async () => {
    const client = { data: { userId: 42 } } as unknown as Parameters<
      ChatGateway['send']
    >[0];
    const message = { id: 7, content: 'hello' };
    isUserInChat.mockResolvedValue(true);
    createMessage.mockResolvedValue(message);

    await expect(
      gateway.send(client, { chatId: 3, content: 'hello' }),
    ).resolves.toBe(message);

    expect(createMessage).toHaveBeenCalledTimes(1);
    expect(emitNewMessage).not.toHaveBeenCalled();
  });
});
