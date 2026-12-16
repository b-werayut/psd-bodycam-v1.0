import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, IsUUID, Length, Matches, MaxLength } from 'class-validator';

export class PasswordResetRequestDto {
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

  @ApiProperty({ example: '258147' })
  @IsString()
  @Matches(/^\d{6}$/, { message: 'PIN ต้องเป็นตัวเลข 6 หลัก' })
  pin!: string;

  @ApiProperty({ format: 'uuid', description: 'installationId ของเครื่องที่ขอ ต้องส่งค่าเดิมตอน verify' })
  @IsUUID('all', { message: 'installationId ไม่ถูกต้อง' })
  installationId!: string;
}

export class PasswordResetRequestedDto {
  @ApiProperty({ example: '12' })
  requestId!: string;

  @ApiProperty({ example: 300, description: 'อายุรหัส 4 หลัก (วินาที)' })
  expiresIn!: number;
}

export class PasswordResetVerifyDto {
  @ApiProperty({ example: '12' })
  @IsString()
  @Matches(/^\d{1,18}$/, { message: 'requestId ไม่ถูกต้อง' })
  requestId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('all', { message: 'installationId ไม่ถูกต้อง' })
  installationId!: string;

  @ApiProperty({ example: '4821' })
  @IsString()
  @Matches(/^\d{4}$/, { message: 'รหัสยืนยันต้องเป็นตัวเลข 4 หลัก' })
  code!: string;

  @ApiProperty()
  @IsString()
  @Length(10, 200, { message: 'รหัสผ่านใหม่ต้องยาว 10–200 ตัวอักษร' })
  newPassword!: string;
}
