import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { AttachmentDto } from '../files/attachments';

export class DirectRoomDto {
  @IsString()
  @MinLength(1, { message: 'Выберите сотрудника' })
  targetUserId!: string;
}

export class CreateGroupRoomDto {
  @IsString()
  @MinLength(1, { message: 'Укажите название группы' })
  title!: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'Добавьте хотя бы одного участника' })
  @IsString({ each: true })
  memberIds!: string[];
}

export class UpdateGroupRoomDto {
  @IsOptional()
  @IsString()
  @MinLength(1, { message: 'Укажите название группы' })
  title?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  memberIds?: string[];
}

export class CreateChatMessageDto {
  @IsOptional()
  @IsUUID('4')
  requestId?: string;

  @ValidateIf((dto: CreateChatMessageDto) => !dto.attachments?.length)
  @IsString()
  @MinLength(1, { message: 'Напишите сообщение' })
  @MaxLength(20000)
  text?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AttachmentDto)
  attachments?: AttachmentDto[];
}
