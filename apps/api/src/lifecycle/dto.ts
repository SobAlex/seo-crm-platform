import { IsIn, IsOptional, IsString } from 'class-validator';

export const TEMPLATE_KINDS = ['project-type', 'roadmap-template', 'plan-template', 'workflow-template', 'brief-template'] as const;
export const RECORD_KINDS = [...TEMPLATE_KINDS, 'client', 'project', 'task', 'roadmap', 'stage', 'work', 'plan', 'report', 'brief'] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];
export const OPERATIONS = ['archive', 'trash', 'restore', 'purge'] as const;
export type LifecycleOperation = (typeof OPERATIONS)[number];

export class LifecycleListDto {
  @IsIn(RECORD_KINDS)
  kind!: RecordKind;

  @IsIn(['archive', 'trash', 'legacy'])
  state!: 'archive' | 'trash' | 'legacy';
}

export class ChangeLifecycleDto {
  @IsIn(RECORD_KINDS)
  kind!: RecordKind;

  @IsIn(OPERATIONS)
  operation!: LifecycleOperation;

  @IsOptional()
  @IsIn(['DELETE'])
  confirmation?: 'DELETE';
}

export class ArchiveCompanyDto {
  @IsString()
  name!: string;
}
