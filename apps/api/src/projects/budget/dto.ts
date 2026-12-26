import { ProjectExpenseCategory, ProjectExpenseSource } from '@prisma/client';
import { IsBoolean, IsEnum, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength, ValidateIf } from 'class-validator';

export const MONTH = /^[1-9]\d{3}-(0[1-9]|1[0-2])$/;
const DAY = /^[1-9]\d{3}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MONEY = /^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/;
const RATE = /^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/;

export class BudgetConditionsDto {
  @Matches(MONTH)
  month!: string;

  @ValidateIf((_dto, value) => value !== null)
  @Matches(MONEY)
  budget!: string | null;

  @ValidateIf((_dto, value) => value !== null)
  @Matches(RATE)
  hourlyRate!: string | null;
}

export class ExpenseInputDto {
  @Matches(DAY)
  incurredOn!: string;

  @IsEnum(ProjectExpenseCategory)
  category!: ProjectExpenseCategory;

  @IsEnum(ProjectExpenseSource)
  source!: ProjectExpenseSource;

  @IsString()
  @MinLength(1)
  @MaxLength(500)
  description!: string;

  @Matches(MONEY)
  amount!: string;

  @IsOptional()
  @IsString()
  attachmentUrl?: string;
}

export class CreateExpenseDto extends ExpenseInputDto {
  @IsOptional()
  @IsString()
  commentId?: string;

  @IsOptional()
  @IsString()
  taskId?: string;

  @IsOptional()
  @IsUUID('4')
  requestId?: string;
}

export class CorrectExpenseDto {
  @IsOptional()
  @IsString()
  taskId?: string;

  @IsOptional()
  @Matches(DAY)
  incurredOn?: string;

  @IsOptional()
  @IsEnum(ProjectExpenseCategory)
  category?: ProjectExpenseCategory;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsString()
  attachmentUrl?: string | null;

  @IsOptional()
  @Matches(MONEY)
  amount?: string;

  @IsOptional()
  @IsEnum(ProjectExpenseSource)
  source?: ProjectExpenseSource;

  @IsOptional()
  @IsBoolean()
  voided?: boolean;

  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  reason!: string;
}
