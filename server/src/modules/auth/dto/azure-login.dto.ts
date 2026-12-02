import { Type } from 'class-transformer';
import { IsNotEmpty, IsOptional, IsString, MaxLength, ValidateNested } from 'class-validator';
import { MobileDeviceDto } from './mobile-device.dto';

export class AzureLoginDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(20_000)
  idToken!: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => MobileDeviceDto)
  device?: MobileDeviceDto;
}
