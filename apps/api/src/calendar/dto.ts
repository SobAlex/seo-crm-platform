import { CalendarEventKind } from '@prisma/client';
import { ArrayMaxSize, IsArray, IsEnum, IsISO8601, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

export class CalendarEventDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  description?: string;

  @IsEnum(CalendarEventKind)
  kind!: CalendarEventKind;

  @IsISO8601({ strict: true, strictSeparator: true })
  startsAt!: string;

  @IsInt()
  @Min(1)
  @Max(1440)
  durationMin!: number;

  @IsOptional()
  @IsISO8601({ strict: true, strictSeparator: true })
  remindAt?: string;

  @IsOptional()
  @IsString()
  projectId?: string;

  @IsOptional()
  @IsString()
  clientId?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  participantIds?: string[];
}
