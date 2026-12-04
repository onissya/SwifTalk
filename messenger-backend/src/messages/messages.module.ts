import { Module } from '@nestjs/common';
import { MessagesService } from './messages.service';
import { MessagesController } from './messages.controller';
import { RealtimeModule } from '../realtime/realtime.module';
import { AttachmentsModule } from '../attachments/attachments.module';
import { ChatParticipantGuard } from './guards/chat-participant.guard';

@Module({
  imports: [RealtimeModule, AttachmentsModule],
  providers: [MessagesService, ChatParticipantGuard],
  controllers: [MessagesController],
  exports: [MessagesService],
})
export class MessagesModule {}
