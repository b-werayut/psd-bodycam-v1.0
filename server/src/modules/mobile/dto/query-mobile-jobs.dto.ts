import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';

export const MOBILE_JOB_FILTERS = ['planned', 'open', 'recent'] as const;
export type MobileJobFilter = (typeof MOBILE_JOB_FILTERS)[number];

export class QueryMobileJobsDto {
  @ApiPropertyOptional({
    enum: MOBILE_JOB_FILTERS,
    description: 'ไม่ส่ง = planned + open (open ก่อน) · recent = ปิด / ยกเลิกภายใน 7 วัน',
  })
  @IsOptional()
  @IsIn(MOBILE_JOB_FILTERS)
  status?: MobileJobFilter;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 20;
}
