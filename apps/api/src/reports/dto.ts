import { ReportStatus } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsArray, IsEmail, IsEnum, IsOptional, IsString, Matches, MinLength } from 'class-validator';

export class GenerateReportDto {
  @IsString()
  @MinLength(1, { message: 'Укажите проект' })
  projectId!: string;

  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Укажите месяц в формате ГГГГ-ММ' })
  month!: string;

  @IsOptional()
  @IsString()
  summaryText?: string;
}

export class UpdateReportDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  title?: string;

  @IsOptional()
  @IsString()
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
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' && value.trim() === '' ? undefined : value))
  @IsEmail({}, { message: 'Укажите корректный email' })
  email?: string;
}
