import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma.service';

@Injectable()
export class ChatService {
  constructor(private prisma: PrismaService) {}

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
        participants: {
          every: { id: { in: [currentUserId, secondUserId] } },
        },
        AND: [
          { participants: { some: { id: currentUserId } } },
          { participants: { some: { id: secondUserId } } },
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
          connect: [{ id: currentUserId }, { id: secondUserId }],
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

  async getUserChats(currentUserId: number) {
    return this.prisma.chat.findMany({
      where: { participants: { some: { id: currentUserId } } },
      select: {
        id: true,
        createdAt: true,
        name: true,
        participants: {
          select: { id: true, username: true },
        },
      },
    });
  }
}
