import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class ChatService {
  constructor(private prisma: PrismaService) {}

  async createChat(
    currentUserId: number,
    secondUserId: number,
    chatName: string,
  ) {
    if (currentUserId === secondUserId) {
      throw new BadRequestException('Cannot create chat with yourself');
    }

    if (!chatName?.trim()) {
      // ✅ FIX
      throw new BadRequestException('Chat name cannot be empty');
    }

    const secondUser = await this.prisma.user.findUnique({
      where: { id: secondUserId },
    });

    if (!secondUser) {
      throw new NotFoundException('Second user does not exist');
    }

    const existingChat = await this.prisma.chat.findFirst({
      where: {
        AND: [
          { participants: { some: { userId: currentUserId } } },
          { participants: { some: { userId: secondUserId } } },
        ],
      },
      include: {
        _count: {
          select: { participants: true },
        },
      },
    });

    if (existingChat && existingChat._count.participants === 2) {
      throw new BadRequestException('Chat already exists');
    }

    const directPairKey = [currentUserId, secondUserId]
      .sort((a, b) => a - b)
      .join(':');
    try {
      return await this.prisma.chat.create({
        data: {
          name: chatName,
          directPairKey,
          participants: {
            create: [
              { user: { connect: { id: currentUserId } } },
              { user: { connect: { id: secondUserId } } },
            ],
          },
        },
        include: { participants: true },
      });
    } catch (error) {
      const target =
        error instanceof Prisma.PrismaClientKnownRequestError
          ? error.meta?.target
          : undefined;
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002' &&
        (Array.isArray(target)
          ? target.includes('directPairKey')
          : typeof target === 'string'
            ? target.includes('directPairKey')
            : error.message.includes('Chat_directPairKey_key'))
      ) {
        throw new BadRequestException('Chat already exists');
      }
      throw error;
    }
  }

  async getUserChats(userId: number) {
    const participants = await this.prisma.chatParticipants.findMany({
      where: { userId },
      include: {
        chat: {
          include: {
            messages: {
              orderBy: { id: 'desc' },
              take: 1,
            },
          },
        },
      },
    });

    const unreadRows = await this.prisma.$queryRaw<
      Array<{ chatId: number; unreadMessages: number | bigint }>
    >`
      SELECT
        cp."chatId" AS "chatId",
        COUNT(m."id")::int AS "unreadMessages"
      FROM "ChatParticipants" cp
      LEFT JOIN "Messages" m
        ON m."chatId" = cp."chatId"
       AND m."id" > COALESCE(cp."lastReadMessageId", 0)
       AND m."senderId" <> ${userId}
      WHERE cp."userId" = ${userId}
      GROUP BY cp."chatId"
    `;

    const unreadMap = new Map<number, number>(
      unreadRows.map((row) => [row.chatId, Number(row.unreadMessages)]),
    );

    return participants.map((p) => ({
      chatId: p.chatId,
      lastMessage: p.chat.messages[0]?.content ?? null,
      unreadMessages: unreadMap.get(p.chatId) ?? 0,
    }));
  }

  async markChatRead(userId: number, chatId: number, lastMessageId: number) {
    const participant = await this.prisma.chatParticipants.findUnique({
      where: {
        userId_chatId: {
          userId,
          chatId,
        },
      },
    });

    if (!participant) {
      throw new ForbiddenException('You are not in this chat');
    }

    const message = await this.prisma.messages.findUnique({
      where: { id: lastMessageId },
      select: { chatId: true },
    });

    if (!message || message.chatId !== chatId) {
      throw new BadRequestException('Message does not belong to this chat');
    }

    await this.prisma.chatParticipants.updateMany({
      where: {
        userId,
        chatId,
        OR: [
          { lastReadMessageId: null },
          { lastReadMessageId: { lt: lastMessageId } },
        ],
      },
      data: { lastReadMessageId: lastMessageId },
    });

    return this.prisma.chatParticipants.findUniqueOrThrow({
      where: { userId_chatId: { userId, chatId } },
    });
  }

  async isUserInChat(userId: number, chatId: number): Promise<boolean> {
    const count = await this.prisma.chatParticipants.count({
      where: { userId, chatId },
    });

    return count > 0;
  }
}
