import {
  ConnectedSocket,
  MessageBody,
  WebSocketServer,
  WebSocketGateway,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  Ack,
} from '@nestjs/websockets';
import {
  HttpException,
  Logger,
  UseFilters,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Server, Socket } from 'socket.io';
import { IncomingMessage } from 'node:http';
import { MessagesService } from '../messages/messages.service';
import { ChatService } from './chat.service';
import { RealtimeService } from '../realtime/realtime.service';
import { PresenceService } from '../realtime/presence.service';
import { PRESENCE_HEARTBEAT_MIN_INTERVAL_MS } from '../realtime/presence.constants';
import { ChatEventDto } from './dto/chat-event.dto';
import { LeaveChatDto } from './dto/chat-event.dto';
import { ReadMessagesEventDto } from './dto/read-messages-event.dto';
import { CreateMessageDto } from '../messages/dto/create-message.dto';
import {
  allowValidatedFrontendOrigin,
  allowValidatedSocketOrigin,
} from '../configure-app';
import { authenticateSocketHandshake } from './socket-auth';
import { WsExceptionFilter } from '../common/filters/ws-exception.filter';

type AuthenticatedSocket = Omit<Socket, 'data'> & {
  data: {
    userId?: number;
    expiresAtMs?: number;
    presenceLastHeartbeatAt?: number;
  };
};
type Ack<T extends object> = (value: EventAck<T>) => void;
type EventAck<T> =
  | ({ ok: true } & T)
  | {
      ok: false;
      error: {
        code:
          | 'BAD_REQUEST'
          | 'FORBIDDEN'
          | 'NOT_FOUND'
          | 'INTERNAL_SERVER_ERROR';
        message: string;
      };
    };

@WebSocketGateway({
  cors: {
    credentials: true,
    origin: allowValidatedFrontendOrigin,
  },
  allowRequest: (
    request: IncomingMessage,
    callback: (error: string | null | undefined, allowed: boolean) => void,
  ) => allowValidatedSocketOrigin(request, callback),
})
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
@UseFilters(WsExceptionFilter)
export class ChatGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(ChatGateway.name);
  @WebSocketServer()
  server!: Server;

  private expiryTimers = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly messageService: MessagesService,
    private readonly chatService: ChatService,
    private readonly realtimeService: RealtimeService,
    private readonly presenceService: PresenceService,
    private readonly configService: ConfigService,
  ) {}

  private getUserId(client: AuthenticatedSocket): number {
    const { userId } = client.data;
    if (typeof userId !== 'number') {
      client.disconnect(true);
      throw new Error('Unauthenticated socket');
    }
    return userId;
  }

  afterInit(server: Server) {
    this.realtimeService.setServer(server);
    server.use((socket: Socket, next: (error?: Error) => void) => {
      try {
        const session = authenticateSocketHandshake(
          socket.handshake.headers.cookie,
          socket.handshake.headers.origin,
          this.configService.getOrThrow<string>('JWT_SECRET'),
          this.configService.getOrThrow<string>('FRONTEND_ORIGIN'),
        );
        const client = socket as AuthenticatedSocket;
        client.data.userId = session.userId;
        client.data.expiresAtMs = session.expiresAtMs;
        next();
      } catch {
        const error = new Error('Unauthorized') as Error & {
          data: { code: 'UNAUTHORIZED' };
        };
        error.data = { code: 'UNAUTHORIZED' };
        next(error);
      }
    });
  }

  async handleConnection(client: AuthenticatedSocket): Promise<void> {
    const userId = this.getUserId(client);
    void client.join(`user_${userId}`);
    client.data.presenceLastHeartbeatAt = Date.now();
    try {
      await this.presenceService.registerConnection(userId, client.id);
    } catch {
      this.logger.warn('Could not register a realtime presence lease.');
    }
    if (!client.connected) {
      await this.presenceService
        .unregisterConnection(userId, client.id)
        .catch(() => undefined);
      return;
    }

    const expiresAtMs = client.data.expiresAtMs;
    if (typeof expiresAtMs === 'number') {
      const timer = setTimeout(
        () => client.disconnect(true),
        Math.max(0, expiresAtMs - Date.now()),
      );
      timer.unref();
      this.expiryTimers.set(client.id, timer);
    }
  }

  async handleDisconnect(client: AuthenticatedSocket): Promise<void> {
    const timer = this.expiryTimers.get(client.id);
    if (timer) clearTimeout(timer);
    this.expiryTimers.delete(client.id);

    const userId = client.data.userId;
    if (typeof userId !== 'number') return;
    try {
      await this.presenceService.unregisterConnection(userId, client.id);
    } catch {
      this.logger.warn('Could not remove a realtime presence lease.');
    }
  }

  @SubscribeMessage('presence_heartbeat')
  async heartbeat(
    @ConnectedSocket() client: AuthenticatedSocket,
  ): Promise<void> {
    const userId = this.getUserId(client);
    const now = Date.now();
    const last = client.data.presenceLastHeartbeatAt ?? 0;
    if (now - last < PRESENCE_HEARTBEAT_MIN_INTERVAL_MS) return;
    client.data.presenceLastHeartbeatAt = now;
    try {
      await this.presenceService.heartbeat(userId, client.id);
    } catch {
      this.logger.warn('Could not refresh a realtime presence lease.');
    }
  }

  @SubscribeMessage('leave_chat')
  async leave(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() { chatId }: LeaveChatDto,
    @Ack() ack: Ack<{ chatId: number }>,
  ): Promise<void> {
    await this.withAck(ack, async () => {
      this.getUserId(client);
      await client.leave(`chat_${chatId}`);
      return { chatId };
    });
  }

  @SubscribeMessage('join_chat')
  async join(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() { chatId }: ChatEventDto,
    @Ack() ack: Ack<{ chatId: number }>,
  ) {
    await this.withAck(ack, async () => {
      const userId = this.getUserId(client);
      if (!(await this.chatService.isUserInChat(userId, chatId))) {
        throw new HttpException('Forbidden', 403);
      }
      await client.join(`chat_${chatId}`);
      return { chatId };
    });
  }

  @SubscribeMessage('send_message')
  async send(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() payload: CreateMessageDto,
    @Ack()
    ack: Ack<{
      message: Awaited<ReturnType<MessagesService['createMessage']>>;
    }>,
  ) {
    await this.withAck(ack, async () => {
      const userId = this.getUserId(client);
      if (!(await this.chatService.isUserInChat(userId, payload.chatId))) {
        throw new HttpException('Forbidden', 403);
      }
      const message = await this.messageService.createMessage(
        userId,
        payload.chatId,
        payload.content,
      );
      return { message };
    });
  }

  @SubscribeMessage('read_messages')
  async read(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() payload: ReadMessagesEventDto,
    @Ack() ack: Ack<{ chatId: number; lastReadMessageId: number }>,
  ) {
    await this.withAck(ack, async () => {
      const userId = this.getUserId(client);
      if (!(await this.chatService.isUserInChat(userId, payload.chatId))) {
        throw new HttpException('Forbidden', 403);
      }
      const participant = await this.chatService.markChatRead(
        userId,
        payload.chatId,
        payload.lastMessageId,
      );
      if (participant.lastReadMessageId === null) {
        throw new Error('Read marker was not persisted');
      }
      const lastReadMessageId = participant.lastReadMessageId;
      this.realtimeService.emitMessagesRead(
        payload.chatId,
        userId,
        lastReadMessageId,
      );
      return { chatId: payload.chatId, lastReadMessageId };
    });
  }

  private async withAck<T extends object>(
    ack: Ack<T> | undefined,
    action: () => Promise<T>,
  ) {
    try {
      const result = await action();
      ack?.({ ok: true, ...result });
    } catch (error) {
      const status = error instanceof HttpException ? error.getStatus() : 500;
      const code =
        status === 400
          ? 'BAD_REQUEST'
          : status === 403
            ? 'FORBIDDEN'
            : status === 404
              ? 'NOT_FOUND'
              : 'INTERNAL_SERVER_ERROR';
      ack?.({
        ok: false,
        error: {
          code,
          message:
            code === 'BAD_REQUEST'
              ? 'Invalid request'
              : code === 'FORBIDDEN'
                ? 'Forbidden'
                : code === 'NOT_FOUND'
                  ? 'Not found'
                  : 'Request failed',
        },
      });
    }
  }

  @SubscribeMessage('typing_start')
  async typingStart(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() payload: ChatEventDto,
  ) {
    const userId = this.getUserId(client);
    if (!(await this.chatService.isUserInChat(userId, payload.chatId))) {
      return client.disconnect(true);
    }
    this.realtimeService.emitTyping(payload.chatId, userId, client.id);
  }

  @SubscribeMessage('typing_stop')
  async typingStop(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() payload: ChatEventDto,
  ) {
    const userId = this.getUserId(client);
    if (!(await this.chatService.isUserInChat(userId, payload.chatId))) {
      return client.disconnect(true);
    }
    this.realtimeService.emitTypingStop(payload.chatId, userId, client.id);
  }
}
