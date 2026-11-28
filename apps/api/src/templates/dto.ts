import { Transform, Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, Min, MinLength, ValidateNested } from 'class-validator';

export class TypeDto {
  @IsString()
  @MinLength(1, { message: 'Укажите название типа' })
  name!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsIn(['violet', 'emerald', 'blue', 'amber', 'cyan', 'rose'])
  color?: string;
}

export class RoadmapDto {
  @IsString()
  projectTypeId!: string;

  @IsString()
  @MinLength(1, { message: 'Укажите название карты' })
  name!: string;
}

export class StageDto {
  @IsString()
  @MinLength(1, { message: 'Укажите название направления' })
  title!: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  monthIndex?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

export class UpdateStageDto {
  @IsOptional()
  @IsString()
  @MinLength(1, { message: 'Укажите название направления' })
  title?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  monthIndex?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

export class WorkDto {
  @IsString()
  @MinLength(1, { message: 'Укажите название работы' })
  title!: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  hours?: number;

  @IsOptional()
  @IsIn(['seo', 'pm', 'contractor'])
  role?: 'seo' | 'pm' | 'contractor';
}

export class UpdateWorkDto {
  @IsOptional()
  @IsString()
  @MinLength(1, { message: 'Укажите название работы' })
  title?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  hours?: number;

  @IsOptional()
  @IsIn(['seo', 'pm', 'contractor'])
  role?: 'seo' | 'pm' | 'contractor';

  @IsOptional()
  @IsString()
  stageId?: string;
}

export class MonthlyPlanItemDto {
  @IsOptional()
  @IsString()
  roadmapTaskTemplateId?: string | null;

  @IsString()
  @MinLength(1, { message: 'Укажите название задачи' })
  title!: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  hours?: number;

  @IsOptional()
  @IsIn(['seo', 'pm', 'contractor'])
  role?: 'seo' | 'pm' | 'contractor';
}

export class MonthlyPlanDto {
  @IsString()
  @MinLength(1, { message: 'Выберите тип проекта' })
  projectTypeId!: string;

  @IsString()
  @MinLength(1, { message: 'Укажите название плана' })
  name!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => MonthlyPlanItemDto)
  items!: MonthlyPlanItemDto[];
}

export class WorkflowDto {
  @IsOptional()
  @IsString()
  @MinLength(1, { message: 'Укажите название процесса' })
  name?: string;

  @IsOptional()
  @IsString()
  @MinLength(1, { message: 'Укажите название процесса' })
  title?: string;

  @IsOptional()
  @IsString()
  color?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  sortOrder?: number;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(2, { message: 'В процессе нужно минимум два статуса' })
  @IsString({ each: true })
  statuses?: string[];
}

export class CreateWorkflowDto {
  @IsOptional()
  @IsString()
  @MinLength(1, { message: 'Укажите название процесса' })
  name?: string;

  @IsOptional()
  @IsString()
  @MinLength(1, { message: 'Укажите название процесса' })
  title?: string;

  @IsOptional()
  @IsString()
  color?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  sortOrder?: number;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(2, { message: 'В процессе нужно минимум два статуса' })
  @IsString({ each: true })
  statuses?: string[];
}

export class BriefQuestionItemDto {
  @IsOptional()
  @IsString()
  id?: string;

  @IsString()
  @MinLength(1, { message: 'Укажите формулировку вопроса' })
  question!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @Transform(({ value }) => (value === 'SELECT' ? 'RADIO' : value))
  @IsIn(['TEXT', 'CHECKBOX', 'RADIO'])
  fieldType!: 'TEXT' | 'CHECKBOX' | 'RADIO';

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  options?: string[];

  @IsOptional()
  @IsBoolean()
  isRequired?: boolean;
}

export class SaveBriefDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  title?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BriefQuestionItemDto)
  questions!: BriefQuestionItemDto[];
}
