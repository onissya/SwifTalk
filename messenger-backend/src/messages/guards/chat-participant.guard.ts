import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Request } from 'express';
import { PrismaService } from '../../prisma.service';

@Injectable()
export class ChatParticipantGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: { userId?: number } }>();
    const rawChatId = request.params.chatId;
    const chatId = Number(rawChatId);
    const userId = request.user?.userId;
    if (
      typeof rawChatId !== 'string' ||
      !/^\d+$/.test(rawChatId) ||
      !Number.isSafeInteger(chatId) ||
      chatId < 1
    ) {
      throw new BadRequestException('Invalid chat ID');
    }
    if (!Number.isSafeInteger(userId) || !userId || userId < 1) {
      throw new ForbiddenException('You are not in this chat');
    }
    const participant = await this.prisma.chatParticipants.findUnique({
      where: { userId_chatId: { userId, chatId } },
      select: { userId: true },
    });
    if (!participant) {
      throw new ForbiddenException('You are not in this chat');
    }
    return true;
  }
}
