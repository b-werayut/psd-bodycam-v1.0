import { Type } from 'class-transformer';
import { IsIn, IsOptional, Matches } from 'class-validator';
import { PageQueryDto } from '../../../common/http/page-query.dto';

export class QueryWorkOrdersDto extends PageQueryDto {
  @IsOptional()
  @IsIn(['online', 'offline'])
  cameraStatus?: 'online' | 'offline';

  @IsOptional()
  @Matches(/^[1-9]\d{0,17}$/)
  deviceId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsIn([1, 2, 3, 6])
  status?: 1 | 2 | 3 | 6;
}
