import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class AuthUserDto {
  @ApiProperty({ example: '12' })
  id!: string;

  @ApiProperty({ example: 'teamleader1' })
  username!: string;

  @ApiProperty({ example: 'สมศักดิ์' })
  firstName!: string;

  @ApiProperty({ example: 'ใจดี' })
  lastName!: string;

  @ApiProperty({ type: String, nullable: true, example: null })
  email!: string | null;

  @ApiProperty({ example: 'TEAM_LEADER', description: 'SUPER_ADMIN · ADMIN · OPERATOR · VIEWER · TEAM_LEADER' })
  roleCode!: string;

  @ApiProperty({ example: 'หัวหน้าทีม' })
  roleName!: string;

  @ApiProperty({ type: [String], example: ['work-orders:read', 'booking:read', 'devices:read', 'streaming:view-live', 'notifications:read'] })
  permissions!: string[];

  @ApiProperty({ example: true, description: 'false = บัญชีที่ยังไม่เคยตั้งรหัสผ่าน (เช่น เข้าด้วย Microsoft)' })
  hasPassword!: boolean;
}

export class AuthDeviceDto {
  @ApiProperty({ example: '3', description: 'ใช้กับ /api/auth/devices/{id} และ /api/notifications/push-tokens' })
  id!: string;

  @ApiProperty({ example: '0b7f1c7e-2a4d-4d8e-9a65-1f7d0d5e8c21' })
  installationId!: string;
}

export class AuthTokensDto {
  @ApiProperty({ description: 'JWT ใส่ใน header Authorization: Bearer … (อายุสั้น)' })
  accessToken!: string;

  @ApiPropertyOptional({
    description: 'มีเมื่อเข้าระบบด้วยเครื่องที่ผูกหรือส่ง refresh token มาทาง header x-refresh-token · แอปมือถือเก็บในหน่วยความจำและแทนด้วย token ใหม่ทุกครั้งที่ refresh',
  })
  refreshToken?: string;

  @ApiProperty({ type: AuthUserDto })
  user!: AuthUserDto;

  @ApiPropertyOptional({ type: AuthDeviceDto, description: 'มีเมื่อ login ด้วย device' })
  device?: AuthDeviceDto;
}

export class UserDeviceDto {
  @ApiProperty({ example: '3' })
  id!: string;

  @ApiProperty({ example: '0b7f1c7e-2a4d-4d8e-9a65-1f7d0d5e8c21' })
  installationId!: string;

  @ApiProperty({ enum: [1, 2], example: 1, description: '1 Android · 2 iOS' })
  platform!: number;

  @ApiProperty({ type: String, nullable: true, example: 'Pixel 8' })
  deviceName!: string | null;

  @ApiProperty({ example: true })
  pushEnabled!: boolean;

  @ApiProperty({ example: false })
  isRevoked!: boolean;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  lastSeenAt!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true, description: 'null = ยังไม่ผูกเครื่อง (เข้าด้วย PIN ไม่ได้)' })
  boundAt!: string | null;

  @ApiProperty({ example: false, description: 'ใส่ PIN ผิดครบ 5 ครั้ง · ปลดโดยผูกเครื่องใหม่' })
  pinLocked!: boolean;

  @ApiProperty({ example: false, description: 'เปิดใช้ biometric login บนเครื่องนี้แล้ว' })
  biometricEnabled!: boolean;
}

export class UserDeviceListDto {
  @ApiProperty({ type: [UserDeviceDto] })
  data!: UserDeviceDto[];
}

export class RevokedDeviceDto {
  @ApiProperty({ example: '3' })
  id!: string;

  @ApiProperty({ example: true })
  revoked!: true;

  @ApiProperty({ example: 1 })
  revokedSessions!: number;

  @ApiProperty({ example: 1 })
  revokedPushTokens!: number;
}
