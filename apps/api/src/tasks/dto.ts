import { TaskLifecycleStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsISO8601, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';
import { AttachmentDto } from '../files/attachments';
import { ExpenseInputDto } from '../projects/budget/dto';

const LIFECYCLE_STATUSES = Object.values(TaskLifecycleStatus);
const TASK_COMMANDS = ['start', 'resume', 'submit', 'complete', 'accept', 'rework'] as const;
export type TaskCommand = (typeof TASK_COMMANDS)[number];

export class TransitionTaskDto {
  @IsIn([...TASK_COMMANDS, 'assign'], { message: 'Укажите действие' })
  action!: TaskCommand | 'assign';

  @IsOptional()
  @IsString()
  comment?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  assigneeId?: string;
}

export class ReworkTaskDto {
  @IsString()
  @MinLength(1)
  text!: string;

  @IsOptional()
  @IsUUID('4')
  requestId?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AttachmentDto)
  attachments?: AttachmentDto[];
}

export class CreateTaskDto {
  @IsOptional()
  @IsUUID('4')
  requestId?: string;

  @IsString()
  @MinLength(1, { message: 'Укажите название задачи' })
  title!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  descriptionFiles?: string[];

  @IsString()
  @MinLength(1, { message: 'Выберите проект' })
  projectId!: string;

  @IsOptional()
  @IsString()
  reporterId?: string;

  @IsOptional()
  @IsString()
  assigneeId?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  collaboratorIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  watcherIds?: string[];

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
  @IsISO8601({ strict: true })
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
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  descriptionFiles?: string[];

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
  planMonth?: string | null;

  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/)
  attachPlanMonth?: string;

  @IsOptional()
  @IsString()
  categoryId?: string;

  @IsOptional()
  @IsString()
  workflowStatusId?: string;

  @IsOptional()
  @IsISO8601({ strict: true })
  deadline?: string | null;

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
  @IsOptional()
  @IsIn(TASK_COMMANDS, { message: 'Укажите переход статуса' })
  action?: TaskCommand;

  @IsOptional()
  @IsIn([...LIFECYCLE_STATUSES, 'REWORK'], { message: 'Укажите корректный статус задачи' })
  status?: TaskLifecycleStatus | 'REWORK';

  @IsOptional()
  @IsBoolean()
  rework?: boolean;

  @IsOptional()
  @IsString()
  @MinLength(1, { message: 'Опишите, что исправить' })
  reason?: string;
}

export class UpdateTaskParticipantsDto {
  @ValidateIf((_dto, value) => value !== undefined)
  @IsString()
  @MinLength(1)
  reporterId?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  assigneeId?: string | null;

  @ValidateIf((_dto, value) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  collaboratorIds?: string[];

  @ValidateIf((_dto, value) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  watcherIds?: string[];
}

export class DuplicateTaskDto {
  @IsOptional()
  @IsUUID('4')
  requestId?: string;
}

export class TimeInputDto {
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999999.99)
  hours!: number;

  @IsOptional()
  @IsISO8601({ strict: true })
  loggedAt?: string;

  @IsOptional()
  @IsString()
  comment?: string;
}

export class TaskTimeDto extends TimeInputDto {
  @IsOptional()
  @IsString()
  commentId?: string;

  @IsOptional()
  @IsUUID('4')
  requestId?: string;
}

export class CreateCommentDto {
  @IsOptional()
  @IsString()
  text?: string;

  @IsOptional()
  @IsUUID('4')
  requestId?: string;

  @IsOptional()
  @IsIn(['internal', 'participants'])
  audience?: 'internal' | 'participants';

  @IsOptional()
  @IsBoolean()
  isInReport?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999999.99)
  hours?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => TimeInputDto)
  timeEntries?: TimeInputDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ExpenseInputDto)
  expenses?: ExpenseInputDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AttachmentDto)
  attachments?: AttachmentDto[];
}

export class TaskCommentReportDto {
  @IsBoolean()
  isInReport!: boolean;

  @IsOptional()
  @IsBoolean()
  clientVisible?: boolean;
}

export class UpdateTaskCommentDto {
  @IsString()
  text!: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AttachmentDto)
  attachments!: AttachmentDto[];
}

export class CorrectTaskTimeDto {
  @IsOptional()
  @IsISO8601({ strict: true })
  loggedAt?: string;

  @IsOptional()
  @IsString()
  comment?: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999999.99)
  hours!: number;

  @IsString()
  @MinLength(1)
  reason!: string;
}
