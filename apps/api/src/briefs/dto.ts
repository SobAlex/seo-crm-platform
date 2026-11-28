import { Transform, Type } from 'class-transformer';
import { IsArray, IsEmail, IsOptional, IsString, MinLength, ValidateNested } from 'class-validator';

export class BriefAnswerInputDto {
  @IsString()
  @MinLength(1)
  questionId!: string;

  @IsOptional()
  @IsString()
  textAnswer?: string;

  @IsOptional()
  @IsString()
  answerText?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  selectedOptions?: string[];
}

export class SubmitBriefDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BriefAnswerInputDto)
  answers!: BriefAnswerInputDto[];
}

export class SendBriefEmailDto {
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' && value.trim() === '' ? undefined : value))
  @IsEmail({}, { message: 'Укажите корректный email' })
  email?: string;
}
