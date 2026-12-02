import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

const trimmedOrUndefined = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || undefined : value;

export const DEVICE_PLATFORMS = [1, 2] as const;

export class MobileDeviceDto {
  @ApiProperty({ format: 'uuid', description: 'UUID ที่แอปสร้างครั้งแรกหลังติดตั้งและเก็บไว้ตลอด' })
  @IsUUID()
  installationId!: string;

  @ApiProperty({ enum: [...DEVICE_PLATFORMS], description: '1 Android · 2 iOS' })
  @IsInt()
  @IsIn(DEVICE_PLATFORMS)
  platform!: 1 | 2;

  @ApiPropertyOptional({ maxLength: 100, example: 'Pixel 8' })
  @Transform(trimmedOrUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  deviceName?: string;
}
