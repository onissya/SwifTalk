import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { RealtimeService } from '../realtime/realtime.service';

@Injectable()
export class ChatService {
  constructor(
    private prisma: PrismaService,
    private readonly realtimeService: RealtimeService,
  ) {}

  async createChat(
    currentUserId: number,
    secondUserId: number,
    ChatName: string,
  ) {
    if (currentUserId == secondUserId) {
      throw new BadRequestException('Cannot create chat with yourself');
    }

    const secondUser = await this.prisma.user.findUnique({
      where: { id: secondUserId },
    });
    if (secondUser == null) {
      throw new NotFoundException('Second user does not exist');
    }

    const existingChat = await this.prisma.chat.findFirst({
      where: {
        AND: [
          { participants: { some: { userId: currentUserId } } },
          { participants: { some: { userId: secondUserId  } } },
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

    const newChat = await this.prisma.chat.create({
      data: {
        name: ChatName,
        participants: {
          create: [
            { user: { connect: { id: currentUserId } } },
            { user: { connect: { id: secondUserId } } }
          ]
        },
      },
      include: {
        participants: true,
      },
    });

    return newChat;
  }

  async getAllChats() {
    return this.prisma.chat.findMany();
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

    const chats = participants.map((participant) => ({
      chatId: participant.chatId,
      lastMessage: participant.chat.messages[0]?.content ?? null,
      unreadMessages: unreadMap.get(participant.chatId) ?? 0,
    }));

    return chats;
  }

  async markChatRead(userId: number, chatId: number) {
    const lastMessage = await this.prisma.messages.findFirst({
      where: { chatId },
      orderBy: { id: 'desc' },
    });

    if (!lastMessage) return;

    const participant = await this.prisma.chatParticipants.update({
      where: {
        userId_chatId: {
          userId,
          chatId,
        },
      },
      data: {
        lastReadMessageId: lastMessage.id,
      },
    });

    this.realtimeService.emitMessagesRead(chatId, userId);
    return participant;
  }
}
