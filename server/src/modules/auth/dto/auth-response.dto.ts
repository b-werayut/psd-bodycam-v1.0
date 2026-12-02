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
    description: 'มีเมื่อส่ง device ตอน login หรือส่ง refresh token มาทาง header x-refresh-token · เก็บใน secure storage และส่งตัวใหม่ทุกครั้งที่ refresh',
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
