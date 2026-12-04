import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { Prisma } from '@prisma/client';
import { PresenceService } from '../realtime/presence.service';

@Injectable()
export class ChatService {
  constructor(
    private prisma: PrismaService,
    private readonly presence: PresenceService,
  ) {}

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

  async getOrCreateFavorite(userId: number): Promise<{ id: number }> {
    const existing = await this.prisma.chat.findUnique({
      where: { favoriteOwnerId: userId },
      select: { id: true },
    });
    if (existing) return existing;

    try {
      const favorite = await this.prisma.$transaction((tx) =>
        tx.chat.create({
          data: {
            name: 'Избранное',
            favoriteOwner: { connect: { id: userId } },
            participants: { create: [{ user: { connect: { id: userId } } }] },
          },
          select: { id: true },
        }),
      );
      return favorite;
    } catch (error) {
      const target =
        error instanceof Prisma.PrismaClientKnownRequestError
          ? error.meta?.target
          : undefined;
      const isFavoriteOwnerConflict =
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002' &&
        (Array.isArray(target)
          ? target.includes('favoriteOwnerId')
          : typeof target === 'string'
            ? target.includes('favoriteOwnerId')
            : error.message.includes('Chat_favoriteOwnerId_key'));
      if (!isFavoriteOwnerConflict) throw error;
      const canonical = await this.prisma.chat.findUnique({
        where: { favoriteOwnerId: userId },
        select: { id: true },
      });
      if (!canonical) throw error;
      return canonical;
    }
  }

  async getUserChats(userId: number) {
    const participants = await this.prisma.chatParticipants.findMany({
      where: { userId },
      orderBy: [
        { chat: { lastMessageAt: { sort: 'desc', nulls: 'last' } } },
        { chat: { createdAt: 'desc' } },
      ],
      select: {
        chatId: true,
        chat: {
          select: {
            favoriteOwnerId: true,
            createdAt: true,
            lastMessageAt: true,
            participants: {
              where: { userId: { not: userId } },
              select: {
                lastReadMessageId: true,
                user: {
                  select: {
                    id: true,
                    username: true,
                    name: true,
                    lastSeenAt: true,
                    avatarStorageKey: true,
                  },
                },
              },
            },
            messages: {
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              take: 1,
              select: {
                content: true,
                attachment: { select: { id: true } },
              },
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

    const directChats = participants.filter(
      (p) => p.chat.favoriteOwnerId === null,
    );
    const peers = directChats.map((p) => p.chat.participants[0].user);
    const presence = await this.presence.getStatuses(
      peers.map((peer) => ({
        id: peer.id,
        lastSeenAt: peer.lastSeenAt,
      })),
    );

    return participants.map((p) => {
      if (p.chat.favoriteOwnerId === userId) {
        return {
          chatId: p.chatId,
          kind: 'FAVORITES' as const,
          peer: null,
          peerLastReadMessageId: null,
          lastMessage: p.chat.messages[0]
            ? p.chat.messages[0].content ||
              (p.chat.messages[0].attachment ? 'Фото' : '')
            : null,
          lastMessageAt: p.chat.lastMessageAt,
          unreadMessages: 0,
        };
      }
      const peerParticipant = p.chat.participants[0];
      const publicPeer = {
        id: peerParticipant.user.id,
        username: peerParticipant.user.username,
        name: peerParticipant.user.name,
        avatarUrl: peerParticipant.user.avatarStorageKey
          ? `/users/${encodeURIComponent(peerParticipant.user.username)}/avatar`
          : null,
      };
      const snapshot = presence.get(peerParticipant.user.id) ?? {
        status: 'unknown' as const,
        lastSeenAt: null,
      };
      return {
        chatId: p.chatId,
        kind: 'DIRECT' as const,
        peer: {
          ...publicPeer,
          presence: {
            status: snapshot.status,
            lastSeenAt: snapshot.lastSeenAt?.toISOString() ?? null,
          },
        },
        peerLastReadMessageId: peerParticipant.lastReadMessageId,
        lastMessage: p.chat.messages[0]
          ? p.chat.messages[0].content ||
            (p.chat.messages[0].attachment ? 'Фото' : '')
          : null,
        lastMessageAt: p.chat.lastMessageAt,
        unreadMessages: unreadMap.get(p.chatId) ?? 0,
      };
    });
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
