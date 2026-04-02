import { Controller, UseGuards, Req, Get, Post, Body, Param } from '@nestjs/common';
import express from 'express';
import { AuthGuard } from '@nestjs/passport';
import { ChatService } from './chat.service';
import { CreateChatDto } from './dto/create-chat.dto';

@UseGuards(AuthGuard('jwt'))
@Controller('chat')
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  @Post()
  async createChat(
    @Req() req: express.Request,
    @Body() createChatDto: CreateChatDto,
  ) {
    const currentUserId = (req.user as any).userId;
    return this.chatService.createChat(
      currentUserId,
      createChatDto.userId,
      createChatDto.chatName,
    );
  }

  @Get('chats') //TODO: change realisation create this dunction only accessible for admin
  async getAllChats() {
    return this.chatService.getAllChats();
  }

  @Get('user')
  async getUserChats(@Req() req: express.Request){
    const currentUserId = (req.user as any).userId;
    return this.chatService.getUserChats(currentUserId);
  }

  @Post(':chatId/read')
  async markChatRead(@Req() req: express.Request, @Param('chatId') chatId: string){
    const userId = (req.user as any).userId;
    return this.chatService.markChatRead(userId, Number(chatId));
  } 

}
