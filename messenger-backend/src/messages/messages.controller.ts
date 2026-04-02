import { Controller, Post, UseGuards, Req, Body, Get, Param, Query } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { MessagesService } from './messages.service';
import express from 'express'; 
import { CreateMessageDto } from './dto/create-message.dto';


@UseGuards(AuthGuard('jwt'))
@Controller('messages')
export class MessagesController {
    constructor(private readonly messageService: MessagesService) {}

    @Post()
    async createMessage(
        @Req() req: express.Request,
        @Body() createMessageDto: CreateMessageDto, 
    ){
        const senderId = (req.user as any).userId;
        return this.messageService.createMessage(senderId, createMessageDto.chatId, createMessageDto.content);
    }
    @Get('chat/:chatId')
    async getChatMessages(
        @Req() req : express.Request,
        @Param('chatId') chatId: string, 
        @Query('limit') limit?: string, 
        @Query('cursor') cursor?: string
    ) {
    const currentUserId = (req.user as any).userId;

    return this.messageService.getChatMessages(
        currentUserId, 
        Number(chatId), 
        limit ? Number(limit) : 20,
        cursor ? Number(cursor) : undefined,
    );
  }
    
}
