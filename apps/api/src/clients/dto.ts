import { Transform, Type } from 'class-transformer';
import { IsArray, IsBoolean, IsEmail, IsIn, IsInt, IsOptional, IsString, MaxLength, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';
import { AttachmentDto } from '../files/attachments';

export class ClientDocumentVisibilityDto {
  @IsBoolean()
  portalVisible!: boolean;
}

export class ClientContactDto {
  @IsString()
  @MinLength(1, { message: 'Укажите имя контакта' })
  name!: string;

  @IsOptional()
  @IsString()
  position?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsEmail({}, { message: 'Укажите корректный email' })
  email?: string;

  @IsOptional()
  @IsString()
  telegram?: string;

  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;
}

export class ClientDto {
  @IsString()
  @MinLength(1, { message: 'Укажите название компании' })
  name!: string;

  @IsString()
  @MinLength(1, { message: 'Укажите контактное лицо' })
  contactPerson!: string;

  @IsEmail({}, { message: 'Укажите корректный email' })
  email!: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  website?: string;

  @IsOptional()
  @IsString()
  inn?: string;

  @IsOptional()
  @Transform(({ value }) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    return trimmed === '' ? undefined : trimmed;
  })
  @IsString()
  @MinLength(2, { message: 'Название города должно содержать минимум 2 символа' })
  @MaxLength(100, { message: 'Название города не должно превышать 100 символов' })
  city?: string;

  @IsOptional()
  @IsString()
  contactPosition?: string;

  @IsOptional()
  @Transform(({ value }) => (value == null || value === '' ? undefined : String(value).trim()))
  @IsString()
  ratePerHour?: string;

  @IsOptional()
  @IsIn(['ACTIVE', 'LEAD', 'PAUSED'])
  status?: 'ACTIVE' | 'LEAD' | 'PAUSED';

  @IsOptional()
  @IsBoolean()
  createBrief?: boolean;
}

export class ClientDocumentDto {
  @IsOptional()
  @IsString()
  title?: string;

  @IsString()
  @MinLength(1, { message: 'Укажите название файла' })
  originalName!: string;

  @IsString()
  @MinLength(1, { message: 'Укажите URL файла' })
  url!: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  size!: number;

  @IsString()
  @MinLength(1)
  mimeType!: string;
}

export class CreateClientCommentDto {
  @ValidateIf((dto: CreateClientCommentDto) => !dto.attachments?.length)
  @IsString()
  @MinLength(1, { message: 'Напишите сообщение' })
  text?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AttachmentDto)
  attachments?: AttachmentDto[];
}
