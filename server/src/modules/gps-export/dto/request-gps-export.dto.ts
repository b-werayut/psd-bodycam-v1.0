import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, Matches } from 'class-validator';
import { IsCanonicalBigIntId } from '../../../common/pipes/bigint-id';
import { GPS_EXPORT_MAX_DEVICES } from '../gps-export-rules';

export class RequestGpsExportDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(GPS_EXPORT_MAX_DEVICES)
  @ArrayUnique()
  @IsCanonicalBigIntId({ each: true })
  deviceIds!: string[];

  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  fromDate!: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  toDate!: string;
}
