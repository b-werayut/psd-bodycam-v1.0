import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, Matches, MaxLength } from 'class-validator';
import { PinChallengeDto } from './pin.dto';

export class BiometricLoginDto extends PinChallengeDto {
  @ApiProperty({ description: 'challenge จาก /auth/biometric/challenge' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  challenge!: string;

  @ApiProperty({ description: 'ลายเซ็น ECDSA P-256 DER base64 จาก biometric key' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(512)
  signature!: string;
}

export class EnableBiometricDto extends BiometricLoginDto {
  @ApiProperty({ description: 'public key สำหรับ biometric login โดยเฉพาะ (P-256 SPKI DER base64)' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(512)
  publicKey!: string;

  @ApiProperty({ description: 'ลายเซ็น DER base64 จาก key ประจำเครื่อง ของข้อความ biometric-enable:<challenge>:<publicKey>' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(512)
  deviceSignature!: string;

  @ApiProperty({ example: '258147' })
  @IsString()
  @Matches(/^\d{6}$/, { message: 'PIN ต้องเป็นตัวเลข 6 หลัก' })
  currentPin!: string;
}
