import { ArrayMaxSize, IsArray, IsIn, IsOptional, IsString, Matches } from 'class-validator';
import { WIDGET_KEYS, type WidgetKey } from './catalog';

export class DashboardSettingsDto {
  @IsArray()
  @ArrayMaxSize(WIDGET_KEYS.length)
  @IsIn(WIDGET_KEYS, { each: true })
  widgets!: WidgetKey[];

  @IsOptional()
  @Matches(/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/)
  month?: string;

  @IsOptional()
  @IsString()
  projectId?: string;

  @IsOptional()
  @IsString()
  userId?: string;

  @IsOptional()
  @IsIn(['', 'seo', 'managers'])
  team?: '' | 'seo' | 'managers';

  @IsOptional()
  @IsIn(['mine', 'all'])
  scope?: 'mine' | 'all';
}
