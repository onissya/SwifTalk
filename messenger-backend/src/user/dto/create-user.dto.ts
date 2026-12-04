import {
  IsEmail,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateBy,
} from 'class-validator';
import {
  isRegistrationPasswordValid,
  MAX_BCRYPT_PASSWORD_BYTES,
  MIN_PASSWORD_CHARACTERS,
} from '../../auth/password-policy';

export class CreateUserDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(32)
  username!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  name?: string;

  @IsString()
  @ValidateBy({
    name: 'registrationPasswordPolicy',
    validator: {
      validate: (value: unknown) =>
        typeof value === 'string' && isRegistrationPasswordValid(value),
      defaultMessage: () =>
        `password must contain at least ${MIN_PASSWORD_CHARACTERS} characters and not exceed ${MAX_BCRYPT_PASSWORD_BYTES} UTF-8 bytes`,
    },
  })
  password!: string;
}
