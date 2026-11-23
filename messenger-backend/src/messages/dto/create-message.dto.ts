import { IsInt, IsString, MaxLength, Min, MinLength } from 'class-validator';

export class CreateMessageDto {
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  content!: string;

  @IsInt()
  @Min(1)
  chatId!: number;
}
