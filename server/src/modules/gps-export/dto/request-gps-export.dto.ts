import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, Matches, ValidateIf } from 'class-validator';
import { IsCanonicalBigIntId } from '../../../common/pipes/bigint-id';
import { GPS_EXPORT_INSTANT_PATTERN, GPS_EXPORT_MAX_DEVICES } from '../gps-export-rules';

const hasTimeBounds = (dto: RequestGpsExportDto) => dto.startAt !== undefined || dto.endAt !== undefined;

export class RequestGpsExportDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(GPS_EXPORT_MAX_DEVICES)
  @ArrayUnique()
  @IsCanonicalBigIntId({ each: true })
  deviceIds!: string[];

  @ValidateIf((dto: RequestGpsExportDto) => !hasTimeBounds(dto))
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  fromDate?: string;

  @ValidateIf((dto: RequestGpsExportDto) => !hasTimeBounds(dto))
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  toDate?: string;

  @ValidateIf(hasTimeBounds)
  @Matches(GPS_EXPORT_INSTANT_PATTERN)
  startAt?: string;

  @ValidateIf(hasTimeBounds)
  @Matches(GPS_EXPORT_INSTANT_PATTERN)
  endAt?: string;
}
