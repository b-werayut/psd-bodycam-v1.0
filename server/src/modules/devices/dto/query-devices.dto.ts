import { Type } from 'class-transformer';
import { IsIn, IsOptional } from 'class-validator';
import { PageQueryDto } from '../../../common/http/page-query.dto';

export class QueryDevicesDto extends PageQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsIn([1, 2, 3, 4])
  status?: 1 | 2 | 3 | 4;

  @IsOptional()
  @Type(() => Number)
  @IsIn([1, 2])
  kind?: 1 | 2;

  @IsOptional()
  @IsIn(['online', 'offline', 'unknown'])
  online?: 'online' | 'offline' | 'unknown';
}
