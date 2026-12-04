import { Injectable } from '@nestjs/common';
import { Server } from 'socket.io';

@Injectable()
export class RealtimeService {
  private server: Server | null = null;

  // 🔌 устанавливается из Gateway
  setServer(server: Server) {
    this.server = server;
  }

  // 🔍 helper — безопасный доступ
  private get io(): Server {
    if (!this.server) {
      throw new Error('WebSocket server not initialized');
    }
    return this.server;
  }

  // 🟢 ONLINE
  emitUserOnline(userId: number, recipientUserIds: number[]): void {
    for (const recipientUserId of recipientUserIds) {
      this.server
        ?.to(`user_${recipientUserId}`)
        .emit('user_online', { userId });
    }
  }

  // 🔴 OFFLINE
  emitUserOffline(
    userId: number,
    lastSeenAt: string,
    recipientUserIds: number[],
  ): void {
    for (const recipientUserId of recipientUserIds) {
      this.server
        ?.to(`user_${recipientUserId}`)
        .emit('user_offline', { userId, lastSeenAt });
    }
  }

  // 💬 NEW MESSAGE
  emitNewMessage(chatId: number, message: unknown) {
    this.io.to(`chat_${chatId}`).emit('new_message', message);
  }

  // ✅ READ RECEIPT
  emitMessagesRead(chatId: number, userId: number, lastReadMessageId: number) {
    this.io.to(`chat_${chatId}`).emit('messages_read', {
      userId,
      chatId,
      lastReadMessageId,
    });
  }

  disconnectUser(userId: number) {
    this.server?.in(`user_${userId}`).disconnectSockets(true);
  }

  // ⌨️ TYPING START
  emitTyping(chatId: number, userId: number, excludeSocketId: string) {
    this.io
      .to(`chat_${chatId}`)
      .except(excludeSocketId) // ✅ FIX: не отправляем самому себе
      .emit('typing_start', { userId, chatId });
  }

  // ⌨️ TYPING STOP
  emitTypingStop(chatId: number, userId: number, excludeSocketId: string) {
    this.io
      .to(`chat_${chatId}`)
      .except(excludeSocketId) // ✅ FIX
      .emit('typing_stop', { userId, chatId });
  }

  // 📦 SEND TO SPECIFIC USER (multi-device)
  emitToUser(socketIds: string[], event: string, payload: unknown) {
    socketIds.forEach((id) => {
      this.io.to(id).emit(event, payload);
    });
  }
}
