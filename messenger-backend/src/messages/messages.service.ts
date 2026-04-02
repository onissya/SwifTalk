import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { RealtimeService } from '../realtime/realtime.service';


@Injectable()
export class MessagesService {
    constructor(
        private prisma: PrismaService,
        private readonly realtimeService: RealtimeService,
    ) {}

    async createMessage(userId: number, chatId: number, content: string){
        
        const chat = await this.prisma.chat.findUnique({
            where: {
                id: chatId
            },
            include: {
                participants: true
            }
        });

        if(!chat){
            throw new NotFoundException('Chat does not exist')
        }
        const isParticipant = chat.participants.some(user => user.userId === userId);

        if(!isParticipant){
            throw new ForbiddenException('You are not in this chat');
        }

        const message = await this.prisma.messages.create({
            data:{
                content,
                chatId,
                senderId: userId,
            } 
        });

        await this.prisma.chatParticipants.update({
            where: { 
                userId_chatId:{
                    userId, chatId
                }
            },
            data: { lastReadMessageId: message.id },
        });

        this.realtimeService.emitNewMessage(chatId, message);

        return message; 
     
    }

    async getChatMessages(
        currentUserId: number, 
        chatId: number, 
        limit = 20, 
        cursor?: number
    ) {    
        const chat = await this.prisma.chat.findUnique({
            where: {
                id: chatId
            },
            include: {
                participants: true
            }
        });

        if(!chat) { 
            throw new NotFoundException('Chat does not exist')
        }

        const isParticipant = chat.participants.some(
            (participant) => participant.userId === currentUserId
        );

        if(!isParticipant){
            throw new ForbiddenException('You are not in this chat');
        }
        
        return this.prisma.messages.findMany({
            where: {
                chatId
            },
            take:limit,
            skip: cursor ? 1 : 0,
            cursor: cursor ? {id: cursor} : undefined,
            orderBy: {
                createdAt: 'desc'
            }
        });
  }

}
