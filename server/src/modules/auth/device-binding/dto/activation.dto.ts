import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';

export class ActivationRequestDto {
  @ApiProperty({ example: 'EMP-0002' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  employeeCode!: string;

  @ApiProperty({ example: '0812345678' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(30)
  phone!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('all', { message: 'installationId ไม่ถูกต้อง' })
  installationId!: string;

  @ApiProperty({ enum: [1, 2], description: '1 = Android, 2 = iOS' })
  @IsIn([1, 2], { message: 'platform ไม่ถูกต้อง' })
  platform!: 1 | 2;

  @ApiPropertyOptional({ example: 'Pixel 8' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  deviceName?: string;

  @ApiProperty({ description: 'push token ของเครื่องนี้ รหัส 4 หลักจะส่งมาที่ token นี้หลังผู้ดูแลอนุมัติ' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(512)
  pushToken!: string;
}

export class ActivationRequestedDto {
  @ApiProperty({ example: '15' })
  requestId!: string;
}

export const ACTIVATION_STATUSES = ['pending-approval', 'code-sent', 'rejected', 'expired', 'used'] as const;
export type ActivationStatus = (typeof ACTIVATION_STATUSES)[number];

export class ActivationStatusDto {
  @ApiProperty({ enum: ACTIVATION_STATUSES })
  status!: ActivationStatus;
}

export class ActivationInstallationDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('all', { message: 'installationId ไม่ถูกต้อง' })
  installationId!: string;
}

export class ActivationVerifyDto extends ActivationInstallationDto {
  @ApiProperty({ example: '15' })
  @IsString()
  @Matches(/^\d{1,18}$/, { message: 'requestId ไม่ถูกต้อง' })
  requestId!: string;

  @ApiProperty({ example: '4821' })
  @IsString()
  @Matches(/^\d{4}$/, { message: 'รหัสยืนยันต้องเป็นตัวเลข 4 หลัก' })
  code!: string;
}

export class ActivationTicketDto {
  @ApiProperty({ description: 'ส่งต่อให้ POST /auth/device-binding พร้อม newPassword' })
  bindingTicket!: string;

  @ApiProperty({ example: 600 })
  expiresIn!: number;
}
