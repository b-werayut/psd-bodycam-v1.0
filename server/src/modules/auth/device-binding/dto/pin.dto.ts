import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, Matches, MaxLength } from 'class-validator';

const DEVICE_ID = /^\d{1,18}$/;
const PIN = /^\d{6}$/;
const PIN_MESSAGE = 'PIN ต้องเป็นตัวเลข 6 หลัก';

export class PinChallengeDto {
  @ApiProperty({ example: '3', description: 'device.id ที่ได้ตอนผูกเครื่อง' })
  @IsString()
  @Matches(DEVICE_ID, { message: 'deviceId ไม่ถูกต้อง' })
  deviceId!: string;
}

export class PinChallengeResponseDto {
  @ApiProperty({ description: 'เซ็นด้วย private key ของเครื่อง (ECDSA P-256, SHA-256, DER) ทั้ง string ตรงตัว' })
  challenge!: string;

  @ApiProperty({ example: 60 })
  expiresIn!: number;
}

export class PinLoginDto extends PinChallengeDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  challenge!: string;

  @ApiProperty({ description: 'ลายเซ็น DER base64 ของ challenge ด้วย key ประจำเครื่อง' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(512)
  signature!: string;

  @ApiProperty({ example: '258147' })
  @IsString()
  @Matches(PIN, { message: PIN_MESSAGE })
  pin!: string;
}

export class SignedRevokeDto extends PinChallengeDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  challenge!: string;

  @ApiProperty({ description: 'ลายเซ็น DER base64 ของ device-revoke:<challenge>:<targetDeviceId> ด้วย recovery key ของเครื่อง deviceId' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(512)
  signature!: string;

  @ApiProperty({ example: '4', description: 'device.id ของเครื่องที่จะยกเลิก (deviceId จากแจ้งเตือนความปลอดภัย)' })
  @IsString()
  @Matches(DEVICE_ID, { message: 'targetDeviceId ไม่ถูกต้อง' })
  targetDeviceId!: string;
}

export class PinChangeDto {
  @ApiProperty({ example: '258147' })
  @IsString()
  @Matches(PIN, { message: PIN_MESSAGE })
  currentPin!: string;

  @ApiProperty({ example: '582941' })
  @IsString()
  @Matches(PIN, { message: PIN_MESSAGE })
  newPin!: string;
}

export class PinResetDto extends PinChallengeDto {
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

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  challenge!: string;

  @ApiProperty({ description: 'ลายเซ็น DER base64 ของ pin-reset:<challenge>:<newPin> ด้วย recovery key (ใช้ได้หลังปลดล็อกหน้าจอ / biometric)' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(512)
  signature!: string;

  @ApiProperty({ example: '582941' })
  @IsString()
  @Matches(PIN, { message: PIN_MESSAGE })
  newPin!: string;
}
