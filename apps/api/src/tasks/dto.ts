import { TaskLifecycleStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsIn, IsNumber, IsOptional, IsString, Matches, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';
import { AttachmentDto } from '../files/attachments';

const LIFECYCLE_STATUSES = Object.values(TaskLifecycleStatus);

export class TransitionTaskDto {
  @IsIn(['submit', 'accept', 'rework', 'assign'], { message: 'Укажите действие' })
  action!: 'submit' | 'accept' | 'rework' | 'assign';

  @IsOptional()
  @IsString()
  comment?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  assigneeId?: string;
}

export class CreateTaskDto {
  @IsString()
  @MinLength(1, { message: 'Укажите название задачи' })
  title!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsString()
  @MinLength(1, { message: 'Выберите проект' })
  projectId!: string;

  @IsOptional()
  @IsString()
  assigneeId?: string;

  @IsOptional()
  @IsString()
  roadmapStageId?: string;

  @IsOptional()
  @IsString()
  roadmapItemId?: string;

  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Укажите месяц плана в формате ГГГГ-ММ' })
  planMonth?: string;

  @IsOptional()
  @IsString()
  categoryId?: string;

  @IsOptional()
  @IsString()
  workflowStatusId?: string;

  @IsOptional()
  @IsString()
  deadline?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  estimatedHours?: number;

  @IsOptional()
  @IsBoolean()
  isInReport?: boolean;

  @IsOptional()
  @IsString()
  reportNote?: string;

  @IsOptional()
  @IsString()
  parentId?: string;

  @IsOptional()
  @IsString()
  parentTaskId?: string;

  @IsOptional()
  @IsIn(LIFECYCLE_STATUSES, { message: 'Укажите корректный статус задачи' })
  status?: TaskLifecycleStatus;

  @IsOptional()
  @IsIn(LIFECYCLE_STATUSES, { message: 'Укажите корректный статус задачи' })
  lifecycleStatus?: TaskLifecycleStatus;
}

export class UpdateTaskDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  title?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  assigneeId?: string;

  @IsOptional()
  @IsString()
  roadmapStageId?: string;

  @IsOptional()
  @IsString()
  roadmapItemId?: string;

  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Укажите месяц плана в формате ГГГГ-ММ' })
  planMonth?: string;

  @IsOptional()
  @IsString()
  categoryId?: string;

  @IsOptional()
  @IsString()
  workflowStatusId?: string;

  @IsOptional()
  @IsString()
  deadline?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  estimatedHours?: number;

  @IsOptional()
  @IsBoolean()
  isInReport?: boolean;

  @IsOptional()
  @IsString()
  reportNote?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  spentHours?: number;

  @IsOptional()
  @IsString()
  reviewComment?: string;

  @IsOptional()
  @IsString()
  parentId?: string | null;

  @IsOptional()
  @IsString()
  parentTaskId?: string | null;

  @IsOptional()
  @IsIn(LIFECYCLE_STATUSES, { message: 'Укажите корректный статус задачи' })
  status?: TaskLifecycleStatus;

  @IsOptional()
  @IsIn(LIFECYCLE_STATUSES, { message: 'Укажите корректный статус задачи' })
  lifecycleStatus?: TaskLifecycleStatus;
}

export class ChangeStatusDto {
  @ValidateIf((dto: ChangeStatusDto) => !dto.status)
  @IsIn(['submit', 'accept', 'rework'], { message: 'Укажите переход статуса' })
  action?: 'submit' | 'accept' | 'rework';

  @ValidateIf((dto: ChangeStatusDto) => !dto.action)
  @IsIn([...LIFECYCLE_STATUSES, 'REWORK'], { message: 'Укажите корректный статус задачи' })
  status?: TaskLifecycleStatus | 'REWORK';

  @IsOptional()
  @IsBoolean()
  rework?: boolean;

  @ValidateIf((dto: ChangeStatusDto) => dto.action === 'rework')
  @IsString()
  @MinLength(1, { message: 'Опишите, что исправить' })
  reason?: string;
}

export class CreateCommentDto {
  @ValidateIf((dto: CreateCommentDto) => !dto.attachments?.length)
  @IsString()
  @MinLength(1, { message: 'Напишите сообщение' })
  text?: string;

  @IsOptional()
  @IsBoolean()
  isInReport?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  hours?: number;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AttachmentDto)
  attachments?: AttachmentDto[];
}
