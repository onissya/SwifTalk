import { IsInt, Min } from 'class-validator';
import { ChatEventDto } from './chat-event.dto';

export class ReadMessagesEventDto extends ChatEventDto {
  @IsInt()
  @Min(1)
  lastMessageId!: number;
}
