import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';

export class DeviceBindingDto {
  @ApiProperty({ description: 'bindingTicket จาก /auth/login หรือ /auth/azure (อายุ 10 นาที)' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  bindingTicket!: string;

  @ApiProperty({ description: 'public key ECDSA P-256 ของเครื่อง (SPKI DER base64) · private key อยู่ใน Keystore / Secure Enclave' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(512)
  publicKey!: string;

  @ApiProperty({ description: 'public key ชุดที่สอง ใช้ได้หลังปลดล็อกหน้าจอ / biometric เท่านั้น (ตั้ง PIN ใหม่เมื่อลืม)' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(512)
  recoveryPublicKey!: string;

  @ApiProperty({ example: '258147', description: 'PIN 6 หลักของบัญชี · ห้ามเลขเรียงหรือเลขซ้ำทั้งชุด' })
  @IsString()
  @Matches(/^\d{6}$/, { message: 'PIN ต้องเป็นตัวเลข 6 หลัก' })
  pin!: string;

  @ApiPropertyOptional({ description: 'บังคับเมื่อ ticket มาจากการเปิดใช้งาน (บัญชีไม่มี Microsoft)' })
  @IsOptional()
  @IsString()
  @Length(10, 200, { message: 'รหัสผ่านใหม่ต้องยาว 10–200 ตัวอักษร' })
  newPassword?: string;

  @ApiPropertyOptional({ example: '3', description: 'เครื่องที่ผูกอยู่ที่จะยกเลิกแทน เมื่อผูกครบ 2 เครื่องแล้ว' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{1,18}$/, { message: 'replaceDeviceId ไม่ถูกต้อง' })
  replaceDeviceId?: string;

  @ApiPropertyOptional({ description: 'FCM / APNs token ของเครื่องนี้' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(512)
  pushToken?: string;
}
