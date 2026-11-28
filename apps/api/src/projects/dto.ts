import { Type } from 'class-transformer';
import { IsArray, IsIn, IsInt, IsNumber, IsOptional, IsString, Matches, Min, MinLength } from 'class-validator';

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

  @Type(() => Number)
  @IsInt()
  @Min(0)
  factTraffic!: number;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  factLeads!: number;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  factTop10!: number;
}

export class ApplyMonthlyPlanDto {
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Укажите месяц ГГГГ-ММ' })
  month!: string;

  @IsOptional()
  @IsString()
  monthlyPlanId?: string;
}
