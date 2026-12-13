import { ReportClientResponse, ReportStatus } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsArray, IsEmail, IsEnum, IsIn, IsISO8601, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';

export class GenerateReportDto {
  @IsString()
  @MinLength(1, { message: 'Укажите проект' })
  projectId!: string;

  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Укажите месяц в формате ГГГГ-ММ' })
  month!: string;

  @IsOptional()
  @IsString()
  @MaxLength(20000)
  summaryText?: string;
}

export class UpdateReportDto {
  @IsOptional()
  @IsISO8601({ strict: true, strictSeparator: true })
  @Matches(/(?:Z|[+-]\d{2}:\d{2})$/i)
  dueAt?: string | null;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(300)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20000)
  summaryText?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  taskIds?: string[];
}

export class UpdateReportStatusDto {
  @IsEnum(ReportStatus, { message: 'Укажите статус отчёта' })
  status!: ReportStatus;
}

export class SendReportDto {
  @IsUUID()
  publicationId!: string;

  @IsUUID('4')
  requestId!: string;

  @IsIn(['LINK', 'PDF'])
  channel!: 'LINK' | 'PDF';

  @IsOptional()
  @IsString()
  contactId?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' && value.trim() === '' ? undefined : value))
  @IsEmail({}, { message: 'Укажите корректный email' })
  email?: string;
}

export class RespondReportDto {
  @IsEnum(ReportClientResponse)
  status!: ReportClientResponse;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  comment?: string;
}
