import { IsBoolean, IsEmail, IsOptional, IsString, Matches, MaxLength, MinLength, ValidateIf } from 'class-validator';
import { StrictAuthInput } from './input-validation';
import { tokenPattern } from './auth-config';

export class EmailDto extends StrictAuthInput {
  @IsEmail({}, { message: 'Укажите корректный email' })
  @MaxLength(254)
  email!: string;
}

export class LoginDto extends EmailDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;

  @IsOptional()
  @IsBoolean()
  remember?: boolean;
}

export class AccountNameDto extends StrictAuthInput {
  @IsString()
  @Matches(/\S/)
  @MaxLength(80)
  firstName!: string;

  @IsString()
  @Matches(/\S/)
  @MaxLength(80)
  lastName!: string;
}

export class CompanyNameDto extends StrictAuthInput {
  @IsString()
  @Matches(/\S/)
  @MaxLength(160)
  companyName!: string;
}

export class RegisterCompanyDto extends AccountNameDto {
  @IsEmail({}, { message: 'Укажите корректный email' })
  @MaxLength(254)
  email!: string;

  @IsString()
  @Matches(/\S/)
  @MaxLength(160)
  companyName!: string;

  @IsString()
  @MaxLength(63)
  slug!: string;
}

export class TokenDto extends StrictAuthInput {
  @Matches(tokenPattern)
  token!: string;
}

export class PasswordTokenDto extends TokenDto {
  @IsString()
  @MinLength(10, { message: 'Пароль должен содержать не менее 10 символов' })
  @MaxLength(72)
  password!: string;
}

export class RegisterByInviteDto extends TokenDto {
  @IsString()
  @IsOptional()
  @Matches(/\S/)
  @MaxLength(80)
  firstName?: string;

  @IsString()
  @IsOptional()
  @Matches(/\S/)
  @MaxLength(80)
  lastName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(72)
  password?: string;
}

export class UpdateProfileDto extends StrictAuthInput {
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Matches(/\S/)
  @MaxLength(80)
  firstName?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(80)
  lastName?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(50)
  phone?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(80)
  telegram?: string;
}

export class ChangePasswordDto extends StrictAuthInput {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  currentPassword!: string;

  @IsString()
  @MinLength(10)
  @MaxLength(72)
  password!: string;
}

export class ChangeEmailDto extends EmailDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  currentPassword!: string;
}

export class UpdateCompanyDto extends StrictAuthInput {
  @IsString()
  @Matches(/\S/)
  @MaxLength(160)
  name!: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  inn?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  city?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  address?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  email?: string;
}

export class WorkspaceAuthorizeDto extends StrictAuthInput {
  @IsString()
  @MaxLength(260)
  target!: string;

  @Matches(tokenPattern)
  state!: string;

  @Matches(tokenPattern)
  challenge!: string;

  @IsString()
  @MaxLength(2048)
  returnPath!: string;
}

export class WorkspaceExchangeDto extends StrictAuthInput {
  @Matches(tokenPattern)
  code!: string;

  @Matches(tokenPattern)
  verifier!: string;

  @Matches(tokenPattern)
  state!: string;

  @IsString()
  @MaxLength(300)
  callback!: string;
}
