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

    const message = await this.prisma.$transaction(async (transaction) => {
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

      return createdMessage;
    });

    this.realtimeService.emitNewMessage(chatId, message);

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
