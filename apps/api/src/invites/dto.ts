import {
  IsEmail,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';

import { StrictAuthInput } from '../auth/input-validation';

export class CreateInviteDto extends StrictAuthInput {
  @IsOptional()
  @IsUUID('4')
  requestId?: string;

  @IsEmail({}, { message: 'Укажите корректный email' })
  @MaxLength(254)
  email!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(32)
  role!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  firstName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  lastName?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  clientId?: string;
}

export class RetryInviteDto extends StrictAuthInput {
  @IsUUID('4')
  requestId!: string;
}
