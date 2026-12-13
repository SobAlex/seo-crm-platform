import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsEmail, IsOptional, IsString, IsUUID, MaxLength, MinLength, ValidateNested } from 'class-validator';

export class BriefAnswerInputDto {
  @IsString()
  @MinLength(1)
  questionId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(10000)
  textAnswer?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10000)
  answerText?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  selectedOptions?: string[];
}

export class SubmitBriefDto {
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => BriefAnswerInputDto)
  answers!: BriefAnswerInputDto[];
}

export class SendBriefEmailDto {
  @IsUUID('4')
  requestId!: string;

  @IsOptional()
  @IsString()
  contactId?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' && value.trim() === '' ? undefined : value))
  @IsEmail({}, { message: 'Укажите корректный email' })
  email?: string;
}

export class CreateBriefDto {
  @IsOptional()
  @IsString()
  templateId?: string;
}
