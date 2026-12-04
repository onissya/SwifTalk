import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Res,
  Query,
  Req,
  UploadedFile,
  UseFilters,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { FileInterceptor } from '@nestjs/platform-express';
import { MessagesService } from './messages.service';
import express from 'express';
import { CreateMessageDto } from './dto/create-message.dto';
import { GetMessagesQueryDto } from './dto/get-messages-query.dto';
import { ChatParticipantGuard } from './guards/chat-participant.guard';
import { imageUploadOptions } from '../attachments/multer-options';
import { MulterExceptionFilter } from './multer-exception.filter';
import { Response } from 'express';
import type { Express } from 'express';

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

  @UseGuards(ChatParticipantGuard)
  @UseFilters(MulterExceptionFilter)
  @UseInterceptors(FileInterceptor('file', imageUploadOptions))
  @Post('chat/:chatId/image')
  async createImageMessage(
    @Req() req: AuthenticatedRequest,
    @Param('chatId', ParseIntPipe) chatId: number,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (chatId < 1) throw new BadRequestException('Invalid chat ID');
    return this.messageService.createImageMessage(
      req.user.userId,
      chatId,
      file,
    );
  }

  @Get('attachments/:attachmentId')
  async getAttachment(
    @Req() req: AuthenticatedRequest,
    @Param('attachmentId', ParseIntPipe) attachmentId: number,
    @Res() response: Response,
  ) {
    const attachment = await this.messageService.getAttachment(
      req.user.userId,
      attachmentId,
    );
    response.set({
      'Content-Type': attachment.mimeType,
      'Content-Disposition': 'inline',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    });
    attachment.stream.on('error', () => response.destroy());
    attachment.stream.pipe(response);
  }
}
