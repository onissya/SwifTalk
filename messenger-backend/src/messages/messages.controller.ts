import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { MessagesService } from './messages.service';
import express from 'express';
import { CreateMessageDto } from './dto/create-message.dto';
import { GetMessagesQueryDto } from './dto/get-messages-query.dto';

type AuthenticatedRequest = express.Request & {
  user: { userId: number };
};

@UseGuards(AuthGuard('jwt'))
@Controller('messages')
export class MessagesController {
  constructor(private readonly messageService: MessagesService) {}

  @Post()
  async createMessage(
    @Req() req: AuthenticatedRequest,
    @Body() createMessageDto: CreateMessageDto,
  ) {
    const senderId = req.user.userId;
    return this.messageService.createMessage(
      senderId,
      createMessageDto.chatId,
      createMessageDto.content,
    );
  }
  @Get('chat/:chatId')
  async getChatMessages(
    @Req() req: AuthenticatedRequest,
    @Param('chatId', ParseIntPipe) chatId: number,
    @Query() query: GetMessagesQueryDto,
  ) {
    const currentUserId = req.user.userId;

    return this.messageService.getChatMessages(
      currentUserId,
      chatId,
      query.limit ?? 20,
      query.cursor,
    );
  }
}
