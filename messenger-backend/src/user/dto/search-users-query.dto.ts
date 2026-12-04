import { Transform, TransformFnParams } from 'class-transformer';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class SearchUsersQueryDto {
  @Transform((params: TransformFnParams): unknown => {
    const value: unknown = params.value;
    return typeof value === 'string' ? value.trim().replace(/^@/, '') : value;
  })
  @IsString()
  @MinLength(2)
  @MaxLength(32)
  q!: string;
}
