import { IsOptional, Matches } from 'class-validator';

export class RangeQueryDto {
  /** YYYY-MM-DD, включительно (локальная дата бизнеса). */
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to?: string;
}
