import { IsInt, Min } from 'class-validator';

export class ReadMessagesDto {
  @IsInt()
  @Min(1)
  lastMessageId!: number;
}
