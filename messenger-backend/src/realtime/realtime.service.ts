import { Injectable } from '@nestjs/common';
import { Server } from 'socket.io';

@Injectable()
export class RealtimeService {
  private server: Server | null = null;

  setServer(server: Server) {
    this.server = server;
  }

  emitUserOnline(userId: number) {
    this.server?.emit('user_online', { userId });
  }

  emitUserOffline(userId: number) {
    this.server?.emit('user_offline', { userId });
  }

  emitNewMessage(chatId: number, message: unknown) {
    this.server?.to(`chat_${chatId}`).emit('new_message', message);
  }

  emitMessagesRead(chatId: number, userId: number) {
    this.server
      ?.to(`chat_${chatId}`)
      .emit('messages_read', { userId, chatId });
  }
}