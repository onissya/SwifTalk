import {
  ConnectedSocket,
  MessageBody,
  WebSocketServer,
  WebSocketGateway,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
} from '@nestjs/websockets';
import { UsePipes, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { Server, Socket } from 'socket.io';
import * as jwt from 'jsonwebtoken';
import { MessagesService } from '../messages/messages.service';
import { ChatService } from './chat.service';
import { RealtimeService } from '../realtime/realtime.service';
import { ChatEventDto } from './dto/chat-event.dto';
import { ReadMessagesEventDto } from './dto/read-messages-event.dto';
import { CreateMessageDto } from '../messages/dto/create-message.dto';
import { allowValidatedFrontendOrigin } from '../configure-app';

type AuthenticatedSocket = Omit<Socket, 'data'> & {
  data: { userId?: number };
};

@WebSocketGateway({
  cors: {
    credentials: true,
    origin: allowValidatedFrontendOrigin,
  },
})
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
export class ChatGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server!: Server;

  private users = new Map<number, Set<string>>();

  constructor(
    private readonly messageService: MessagesService,
    private readonly chatService: ChatService,
    private readonly realtimeService: RealtimeService,
    private readonly configService: ConfigService,
  ) {}

  private getUserId(client: AuthenticatedSocket): number {
    const { userId } = client.data;

    if (typeof userId !== 'number') {
      client.disconnect();
      throw new Error('Unauthenticated socket');
    }

    return userId;
  }

  afterInit() {
    this.realtimeService.setServer(this.server);
  }

  handleConnection(client: AuthenticatedSocket) {
    try {
      const auth = client.handshake.auth as Record<string, unknown>;
      const token = auth.token;

      if (typeof token !== 'string') {
        throw new Error('Missing JWT');
      }

      const decoded = jwt.verify(
        token,
        this.configService.getOrThrow<string>('JWT_SECRET'),
      );

      if (typeof decoded === 'string' || typeof decoded.sub !== 'number') {
        throw new Error('Invalid JWT payload');
      }

      const userId = decoded.sub;
      client.data.userId = userId;

      if (!this.users.has(userId)) {
        this.users.set(userId, new Set());
      }

      const sockets = this.users.get(userId)!;
      const first = sockets.size === 0;

      sockets.add(client.id);

      if (first) this.realtimeService.emitUserOnline(userId);
    } catch {
      client.disconnect();
    }
  }

  handleDisconnect(client: AuthenticatedSocket) {
    const userId = client.data.userId;
    if (typeof userId !== 'number') return;

    const sockets = this.users.get(userId);
    if (!sockets) return;

    sockets.delete(client.id);

    if (sockets.size === 0) {
      this.users.delete(userId);
      this.realtimeService.emitUserOffline(userId);
    }
  }

  @SubscribeMessage('join_chat')
  async join(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() { chatId }: ChatEventDto,
  ) {
    const userId = this.getUserId(client);

    if (!(await this.chatService.isUserInChat(userId, chatId))) {
      return client.disconnect();
    }

    await client.join(`chat_${chatId}`);
  }

  @SubscribeMessage('send_message')
  async send(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() payload: CreateMessageDto,
  ) {
    const userId = this.getUserId(client);

    if (!(await this.chatService.isUserInChat(userId, payload.chatId))) {
      return client.disconnect();
    }

    return this.messageService.createMessage(
      userId,
      payload.chatId,
      payload.content,
    );
  }

  @SubscribeMessage('read_messages')
  async read(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() payload: ReadMessagesEventDto,
  ) {
    const userId = this.getUserId(client);

    if (!(await this.chatService.isUserInChat(userId, payload.chatId))) {
      return client.disconnect();
    }

    await this.chatService.markChatRead(
      userId,
      payload.chatId,
      payload.lastMessageId,
    );

    this.realtimeService.emitMessagesRead(payload.chatId, userId);
  }

  @SubscribeMessage('typing_start')
  async typingStart(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() payload: ChatEventDto,
  ) {
    const userId = this.getUserId(client);

    if (!(await this.chatService.isUserInChat(userId, payload.chatId))) {
      return client.disconnect();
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
      return client.disconnect();
    }

    this.realtimeService.emitTypingStop(payload.chatId, userId, client.id);
  }
}
