import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsISO8601,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

const toNullableNumber = ({ value }: { value: unknown }) => {
  if (value === undefined) return undefined;
  if (value === null || typeof value === 'boolean') return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
};

export class CreateProjectDto {
  @IsString()
  @MinLength(1, { message: 'Укажите название проекта' })
  name!: string;

  @IsOptional()
  @IsString()
  domain?: string;

  @IsOptional()
  @IsString()
  siteUrl?: string;

  @IsOptional()
  @IsString()
  clientId?: string;

  @IsOptional()
  @IsString()
  projectTypeId?: string;

  @IsOptional()
  @IsString()
  roadmapTemplateId?: string;

  @IsOptional()
  @Type(() => Number)
  @Min(0)
  budgetMonthly?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  ratePerHour?: number;

  @IsOptional()
  @IsIn(['ACTIVE', 'ON_HOLD', 'ARCHIVED'])
  status?: 'ACTIVE' | 'ON_HOLD' | 'ARCHIVED';

  @IsOptional()
  @Type(() => Number)
  @Min(0)
  hoursLimit?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  targetTraffic?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  targetLeads?: number;

  @IsOptional()
  @IsString()
  startMonth?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  kpis?: string[];

  @IsOptional()
  @IsString()
  pmId?: string;

  @IsOptional()
  @IsString()
  seoId?: string;
}

export class UpdateProjectDto extends CreateProjectDto {}

export class ProjectMemberDto {
  @IsString()
  @MinLength(1, { message: 'Выберите сотрудника' })
  userId!: string;

  @IsIn(['PM', 'SEO_LEAD', 'EXECUTOR', 'GUEST'])
  projectRole!: 'PM' | 'SEO_LEAD' | 'EXECUTOR' | 'GUEST';
}

export class UpdateProjectMemberDto {
  @IsIn(['PM', 'SEO_LEAD', 'EXECUTOR', 'GUEST'])
  projectRole!: 'PM' | 'SEO_LEAD' | 'EXECUTOR' | 'GUEST';
}

export class ProjectMetricFactDto {
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Укажите месяц ГГГГ-ММ' })
  month!: string;

  @IsOptional()
  @Transform(toNullableNumber)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsInt()
  @Min(0)
  actualTraffic?: number | null;

  @IsOptional()
  @Transform(toNullableNumber)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsInt()
  @Min(0)
  actualLeads?: number | null;

  @IsOptional()
  @Transform(toNullableNumber)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsNumber()
  @Min(0)
  @Max(100)
  actualTop10?: number | null;

  @IsOptional()
  @Transform(toNullableNumber)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsInt()
  @Min(0)
  factTraffic?: number | null;

  @IsOptional()
  @Transform(toNullableNumber)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsInt()
  @Min(0)
  factLeads?: number | null;

  @IsOptional()
  @Transform(toNullableNumber)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsNumber()
  @Min(0)
  @Max(100)
  factTop10?: number | null;
}

export class ProjectMetricPlanItemDto {
  @IsString()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Укажите месяц ГГГГ-ММ' })
  month!: string;

  @IsOptional()
  @Transform(toNullableNumber)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsInt()
  @Min(0)
  plannedTraffic?: number | null;

  @IsOptional()
  @Transform(toNullableNumber)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsInt()
  @Min(0)
  plannedLeads?: number | null;

  @IsOptional()
  @Transform(toNullableNumber)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsNumber()
  @Min(0)
  @Max(100)
  plannedTop10?: number | null;
}

export class UpsertMetricPlansDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ProjectMetricPlanItemDto)
  items!: ProjectMetricPlanItemDto[];
}

export class ProjectMetricFactItemDto {
  @IsString()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Укажите месяц ГГГГ-ММ' })
  month!: string;

  @IsOptional()
  @Transform(toNullableNumber)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsInt()
  @Min(0)
  actualTraffic?: number | null;

  @IsOptional()
  @Transform(toNullableNumber)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsInt()
  @Min(0)
  actualLeads?: number | null;

  @IsOptional()
  @Transform(toNullableNumber)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsNumber()
  @Min(0)
  @Max(100)
  actualTop10?: number | null;
}

export class UpsertMetricFactsDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ProjectMetricFactItemDto)
  items!: ProjectMetricFactItemDto[];
}

export class ApplyMonthlyPlanDto {
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Укажите месяц ГГГГ-ММ' })
  month!: string;

  @IsOptional()
  @IsString()
  monthlyPlanId?: string;
}

export class LoadPlanTemplateDto {
  @IsOptional()
  @IsIn(['append', 'replace'])
  mode?: 'append' | 'replace';

  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  planTemplateId?: string;

  @IsOptional()
  @IsString()
  templateStageId?: string;

  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Укажите месяц ГГГГ-ММ' })
  planMonth!: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  selectedItemIds?: string[];
}

export class ScheduleRoadmapItemDto {
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Укажите месяц ГГГГ-ММ' })
  planMonth!: string;

  @IsOptional()
  @IsString()
  assigneeId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  plannedHours?: number;

  @IsOptional()
  @IsISO8601({ strict: true })
  dueDate?: string;
}

export class CreateWorkingRoadmapDto {
  @IsOptional()
  @IsString()
  templateId?: string;

  @IsOptional()
  @IsBoolean()
  replace?: boolean;
}

export class RoadmapWorkflowDto {
  @IsOptional()
  @IsString()
  workflowId!: string | null;
}

export class WorkingRoadmapStageDto {
  @IsString()
  @MinLength(1)
  title!: string;

  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/)
  month!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

export class WorkingRoadmapItemDto {
  @IsString()
  @MinLength(1)
  title!: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  hours!: number;

  @IsInt()
  @Min(0)
  sortOrder!: number;
}

export class AttachPlanTaskDto {
  @IsString()
  @MinLength(1)
  taskId!: string;
}

export class AddRoadmapItemDto {
  @IsOptional()
  @IsString()
  stageId?: string;

  @IsOptional()
  @IsString()
  newStageTitle?: string;

  @IsString()
  @MinLength(1, { message: 'Укажите название работы' })
  title!: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  hours?: number;

  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Укажите месяц ГГГГ-ММ' })
  planMonth?: string;

  @IsOptional()
  @IsString()
  assigneeId?: string;
}
