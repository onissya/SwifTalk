import {
  WebSocketServer,
  WebSocketGateway,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
} from "@nestjs/websockets";

import { Server, Socket } from "socket.io";
import * as jwt from "jsonwebtoken";
import { MessagesService } from "../messages/messages.service";
import { ChatService } from "./chat.service";
import { RealtimeService } from "../realtime/realtime.service";

type JwtPayload = { id: number };

@WebSocketGateway({
  cors: {
    origin: ["http://localhost:3000"],
  },
})
export class ChatGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server!: Server;

  private users = new Map<number, Set<string>>();

  constructor(
    private readonly messageService: MessagesService,
    private readonly chatService: ChatService,
    private readonly realtimeService: RealtimeService,
  ) {}

  afterInit() {
    this.realtimeService.setServer(this.server);
  }

  handleConnection(client: Socket) {
    try {
      const token = client.handshake.auth.token;
      const decoded = jwt.verify(token, process.env.JWT_SECRET!) as JwtPayload;

      client.data.userId = decoded.id;

      if (!this.users.has(decoded.id)) {
        this.users.set(decoded.id, new Set());
      }

      const sockets = this.users.get(decoded.id)!;
      const first = sockets.size === 0;

      sockets.add(client.id);

      if (first) this.realtimeService.emitUserOnline(decoded.id);
    } catch {
      client.disconnect();
    }
  }

  handleDisconnect(client: Socket) {
    const userId = client.data.userId;
    if (!userId) return;

    const sockets = this.users.get(userId);
    if (!sockets) return;

    sockets.delete(client.id);

    if (sockets.size === 0) {
      this.users.delete(userId);
      this.realtimeService.emitUserOffline(userId);
    }
  }

  @SubscribeMessage("join_chat")
  async join(client: Socket, { chatId }: { chatId: number }) {
    const userId = client.data.userId;

    if (!(await this.chatService.isUserInChat(userId, chatId))) {
      return client.disconnect();
    }

    client.join(`chat_${chatId}`);
  }

  @SubscribeMessage("send_message")
  async send(client: Socket, payload: any) {
    const userId = client.data.userId;

    if (!(await this.chatService.isUserInChat(userId, payload.chatId))) {
      return client.disconnect();
    }

    const message = await this.messageService.createMessage(
      userId,
      payload.chatId,
      payload.content,
    );

    this.realtimeService.emitNewMessage(payload.chatId, message);

    return message;
  }

  @SubscribeMessage("read_messages")
  async read(client: Socket, payload: any) {
    const userId = client.data.userId;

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

  @SubscribeMessage("typing_start")
  async typingStart(client: Socket, payload: any) {
    const userId = client.data.userId;

    if (!(await this.chatService.isUserInChat(userId, payload.chatId))) {
      return client.disconnect();
    }

    this.realtimeService.emitTyping(payload.chatId, userId, client.id);
  }

  @SubscribeMessage('typing_stop')
  async typingStop(client: Socket, payload: any){
    const userId = client.data.userId;

    if (!(await this.chatService.isUserInChat(userId, payload.chatId))) {
      return client.disconnect();
    }

    this.realtimeService.emitTypingStop(payload.chatId, userId, client.id);
  }
}