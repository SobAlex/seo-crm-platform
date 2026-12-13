import { ArrayMaxSize, IsArray, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';

export class ImportQueriesDto {
  @IsString()
  @MinLength(1, { message: 'Добавьте хотя бы одну поисковую фразу' })
  @MaxLength(100_000)
  rawText!: string;
}

export class UpdateSourceDto {
  @IsOptional()
  @Matches(/^\d{0,20}$/)
  metrikaCounter?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @Matches(/^\d{1,20}$/, { each: true })
  goalIds?: string[];
}

export class ReadMetricProviderDto {
  @Matches(/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/)
  month!: string;

  @IsUUID('4')
  requestId!: string;
}
