import {
  ForbiddenException,
  Injectable,
  BadRequestException,
  NotFoundException,
  InternalServerErrorException,
  Optional,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { Prisma } from '@prisma/client';
import { RealtimeService } from '../realtime/realtime.service';
import {
  AttachmentStorageService,
  AllowedImageMime,
} from '../attachments/attachment-storage.service';
import type { Express } from 'express';

@Injectable()
export class MessagesService {
  constructor(
    private prisma: PrismaService,
    private readonly realtimeService: RealtimeService,
    @Optional()
    private readonly storage: AttachmentStorageService = new AttachmentStorageService(),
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

    const safeMessage = { ...message, attachment: null };
    this.realtimeService.emitNewMessage(chatId, safeMessage);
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

    return safeMessage;
  }

  async createImageMessage(
    userId: number,
    chatId: number,
    file: Express.Multer.File,
  ) {
    const chat = await this.prisma.chat.findUnique({
      where: { id: chatId },
      select: { participants: { select: { userId: true } } },
    });
    if (!chat) throw new NotFoundException('Chat does not exist');
    if (
      !chat.participants.some((participant) => participant.userId === userId)
    ) {
      throw new ForbiddenException('You are not in this chat');
    }

    const upload = await this.storage.validate(file);
    let storageKey: string | undefined;
    let committed = false;
    try {
      storageKey = await this.storage.store(upload);
      const finalStorageKey = storageKey;
      const transactionResult: {
        message: Prisma.MessagesGetPayload<{
          include: {
            attachment: {
              select: { id: true; mimeType: true; sizeBytes: true };
            };
          };
        }>;
        recipientUserIds: number[];
      } = await this.prisma.$transaction(async (transaction) => {
        const participants = await transaction.chatParticipants.findMany({
          where: { chatId },
          select: { userId: true },
        });
        const createdMessage = await transaction.messages.create({
          data: {
            content: '',
            chatId,
            senderId: userId,
            attachment: {
              create: {
                storageKey: finalStorageKey,
                mimeType: upload.mimeType,
                sizeBytes: upload.sizeBytes,
              },
            },
          },
          include: {
            attachment: {
              select: { id: true, mimeType: true, sizeBytes: true },
            },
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
            .map(({ userId: participantId }) => participantId)
            .filter((participantId) => participantId !== userId),
        };
      });
      const { message, recipientUserIds } = transactionResult;
      committed = true;
      if (!message.attachment) {
        throw new InternalServerErrorException('Image attachment unavailable');
      }
      const safeMessage = {
        id: message.id,
        chatId: message.chatId,
        senderId: message.senderId,
        content: message.content,
        createdAt: message.createdAt,
        attachment: {
          id: message.attachment.id,
          mimeType: message.attachment.mimeType as AllowedImageMime,
          sizeBytes: message.attachment.sizeBytes,
        },
      };
      this.realtimeService.emitNewMessage(chatId, safeMessage);
      if (recipientUserIds.length > 0) {
        try {
          this.realtimeService.emitMessageNotification(recipientUserIds, {
            chatId,
            messageId: message.id,
            senderId: userId,
            preview: 'Фото',
            createdAt: message.createdAt.toISOString(),
          });
        } catch {
          // Message persistence must not depend on notification delivery.
        }
      }
      return safeMessage;
    } catch (error) {
      if (!committed) {
        await this.storage.removeRequestFiles(upload.temporaryPath, storageKey);
      }
      throw error;
    }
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

    const messages = await this.prisma.messages.findMany({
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
      include: {
        attachment: { select: { id: true, mimeType: true, sizeBytes: true } },
      },
    });
    return messages.map((message) => ({
      ...message,
      attachment: message.attachment
        ? {
            id: message.attachment.id,
            mimeType: message.attachment.mimeType as AllowedImageMime,
            sizeBytes: message.attachment.sizeBytes,
          }
        : null,
    }));
  }

  async getAttachment(userId: number, attachmentId: number) {
    if (!Number.isSafeInteger(attachmentId) || attachmentId < 1) {
      throw new NotFoundException('Image not found');
    }
    const attachment = await this.prisma.messageAttachment.findUnique({
      where: { id: attachmentId },
      select: {
        storageKey: true,
        mimeType: true,
        message: { select: { chatId: true } },
      },
    });
    if (!attachment) throw new NotFoundException('Image not found');
    const membership = await this.prisma.chatParticipants.findUnique({
      where: {
        userId_chatId: { userId, chatId: attachment.message.chatId },
      },
      select: { userId: true },
    });
    if (!membership) throw new NotFoundException('Image not found');
    if (!this.isAllowedMime(attachment.mimeType)) {
      throw new UnsupportedMediaTypeException('Unsupported image format');
    }
    return {
      mimeType: attachment.mimeType,
      stream: await this.storage.openReadStream(attachment.storageKey),
    };
  }

  private isAllowedMime(mimeType: string): mimeType is AllowedImageMime {
    return ['image/jpeg', 'image/png', 'image/webp'].includes(mimeType);
  }
}
