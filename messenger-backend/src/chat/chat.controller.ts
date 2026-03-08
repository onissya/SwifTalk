import { Controller, UseGuards, Req, Get, Post, Body } from '@nestjs/common';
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

  @Get('chats')
  async getAllChats() {
    return this.chatService.getAllChats();
  }

  @Get('user')
  async getUserChats(@Req() req: express.Request){
    const currentUserId = (req.user as any).userId;
    return this.chatService.getUserChats(currentUserId);
  }
}
