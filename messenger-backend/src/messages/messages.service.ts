import {
  ForbiddenException,
  Injectable,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { RealtimeService } from '../realtime/realtime.service';

@Injectable()
export class MessagesService {
  constructor(
    private prisma: PrismaService,
    private readonly realtimeService: RealtimeService,
  ) {}

  async createMessage(userId: number, chatId: number, content: string) {
    const chat = await this.prisma.chat.findUnique({
      where: {
        id: chatId,
      },
      include: {
        participants: true,
      },
    });

    if (!chat) {
      throw new NotFoundException('Chat does not exist');
    }
    const isParticipant = chat.participants.some(
      (user) => user.userId === userId,
    );

    if (!isParticipant) {
      throw new ForbiddenException('You are not in this chat');
    }

    const { message, recipientUserIds } = await this.prisma.$transaction(
      async (transaction) => {
        const participants = await transaction.chatParticipants.findMany({
          where: { chatId },
          select: { userId: true },
        });
        const createdMessage = await transaction.messages.create({
          data: {
            content,
            chatId,
            senderId: userId,
          },
        });

        await transaction.chatParticipants.updateMany({
          where: {
            userId,
            chatId,
            OR: [
              { lastReadMessageId: null },
              { lastReadMessageId: { lt: createdMessage.id } },
            ],
          },
          data: { lastReadMessageId: createdMessage.id },
        });

        await transaction.chat.updateMany({
          where: {
            id: chatId,
            OR: [
              { lastMessageAt: null },
              { lastMessageAt: { lt: createdMessage.createdAt } },
            ],
          },
          data: { lastMessageAt: createdMessage.createdAt },
        });

        return {
          message: createdMessage,
          recipientUserIds: participants
            .map((participant) => participant.userId)
            .filter((participantId) => participantId !== userId),
        };
      },
    );

    this.realtimeService.emitNewMessage(chatId, message);
    if (recipientUserIds.length > 0) {
      const preview = Array.from(content.replace(/\s+/gu, ' ').trim())
        .slice(0, 80)
        .join('');
      try {
        this.realtimeService.emitMessageNotification(recipientUserIds, {
          chatId,
          messageId: message.id,
          senderId: userId,
          preview,
          createdAt: message.createdAt.toISOString(),
        });
      } catch {
        // The message is already committed; a notification must not fail its acknowledgement.
      }
    }

    return message;
  }

  async getChatMessages(
    currentUserId: number,
    chatId: number,
    limit = 20,
    cursor?: number,
  ) {
    const chat = await this.prisma.chat.findUnique({
      where: {
        id: chatId,
      },
      include: {
        participants: true,
      },
    });

    if (!chat) {
      throw new NotFoundException('Chat does not exist');
    }

    const isParticipant = chat.participants.some(
      (participant) => participant.userId === currentUserId,
    );

    if (!isParticipant) {
      throw new ForbiddenException('You are not in this chat');
    }

    const boundedLimit = Number.isFinite(limit)
      ? Math.min(Math.max(Math.trunc(limit), 1), 100)
      : 20;
    let cursorMessage: { id: number; createdAt: Date } | undefined;
    if (cursor !== undefined) {
      if (!Number.isInteger(cursor) || cursor < 1) {
        throw new BadRequestException('Invalid message cursor');
      }
      cursorMessage =
        (await this.prisma.messages.findFirst({
          where: { id: cursor, chatId },
          select: { id: true, createdAt: true },
        })) ?? undefined;
      if (!cursorMessage)
        throw new BadRequestException('Invalid message cursor');
    }

    return this.prisma.messages.findMany({
      where: {
        chatId,
        ...(cursorMessage && {
          OR: [
            { createdAt: { lt: cursorMessage.createdAt } },
            {
              createdAt: cursorMessage.createdAt,
              id: { lt: cursorMessage.id },
            },
          ],
        }),
      },
      take: boundedLimit,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
  }
}
