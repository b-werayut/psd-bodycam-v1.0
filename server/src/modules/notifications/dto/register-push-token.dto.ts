import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsString, IsUUID, Length } from 'class-validator';
import { DEVICE_PLATFORMS } from '../../auth/dto/mobile-device.dto';

const trimmed = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class RegisterPushTokenDto {
  @ApiProperty({ minLength: 20, maxLength: 512, description: 'FCM registration token ของเครื่อง' })
  @Transform(trimmed)
  @IsString()
  @Length(20, 512)
  token!: string;

  @ApiProperty({ enum: [...DEVICE_PLATFORMS], description: '1 = Android · 2 = iOS' })
  @IsInt()
  @IsIn(DEVICE_PLATFORMS)
  platform!: number;

  @ApiProperty({ format: 'uuid', description: 'installationId เดียวกับที่ส่งตอน login' })
  @IsUUID()
  installationId!: string;
}
