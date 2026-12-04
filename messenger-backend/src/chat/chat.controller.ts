import {
  Controller,
  UseGuards,
  Req,
  Get,
  Post,
  Body,
  Param,
  ParseIntPipe,
} from '@nestjs/common';
import express from 'express';
import { AuthGuard } from '@nestjs/passport';
import { ChatService } from './chat.service';
import { CreateChatDto } from './dto/create-chat.dto';
import { ReadMessagesDto } from './dto/read-messages.dto';

type AuthenticatedRequest = express.Request & {
  user: { userId: number };
};

@UseGuards(AuthGuard('jwt'))
@Controller('chat')
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  @Post()
  async createChat(
    @Req() req: AuthenticatedRequest,
    @Body() createChatDto: CreateChatDto,
  ) {
    const currentUserId = req.user.userId;

    return this.chatService.createChat(
      currentUserId,
      createChatDto.userId,
      createChatDto.chatName,
    );
  }

  @Post('favorites')
  async getOrCreateFavorites(@Req() req: AuthenticatedRequest) {
    return this.chatService.getOrCreateFavorite(req.user.userId);
  }

  @Get('user')
  async getUserChats(@Req() req: AuthenticatedRequest) {
    const currentUserId = req.user.userId;
    return this.chatService.getUserChats(currentUserId);
  }

  @Post(':chatId/read')
  async markChatRead(
    @Req() req: AuthenticatedRequest,
    @Param('chatId', ParseIntPipe) chatId: number,
    @Body() body: ReadMessagesDto,
  ) {
    const userId = req.user.userId;

    return this.chatService.markChatRead(userId, chatId, body.lastMessageId);
  }
}
