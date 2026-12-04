import { IsInt, Min } from 'class-validator';

export class ChatEventDto {
  @IsInt()
  @Min(1)
  chatId!: number;
}

export class LeaveChatDto extends ChatEventDto {}
