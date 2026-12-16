import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { SECURITY_EVENTS, type NotificationData, type NotificationTypeName, type SecurityEvent } from '../notification-types';

export class NotificationDataDto implements NotificationData {
  @ApiPropertyOptional({ example: '1042', description: 'เปิดหน้า /mobile/jobs/{workOrderId}' })
  workOrderId?: string;

  @ApiPropertyOptional({ enum: [...SECURITY_EVENTS], description: 'มีเฉพาะ type security-notice' })
  event?: SecurityEvent;

  @ApiPropertyOptional({ example: '12', description: 'เครื่องที่ทำรายการ (security-notice) ไม่มีเมื่อทำผ่านรหัสยืนยัน' })
  deviceId?: string;
}

export class NotificationDto {
  @ApiProperty({ example: '501' })
  id!: string;

  @ApiProperty({ enum: ['team-job-created', 'security-notice'] })
  type!: NotificationTypeName;

  @ApiProperty({ example: 'ใบงานใหม่ของทีม' })
  title!: string;

  @ApiProperty()
  body!: string;

  @ApiProperty({ type: () => NotificationDataDto })
  data!: NotificationDataDto;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  readAt!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

export class NotificationPageDto {
  @ApiProperty({ type: () => [NotificationDto] })
  data!: NotificationDto[];

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  pageSize!: number;

  @ApiProperty({ example: 3 })
  total!: number;
}

export class UnreadCountDto {
  @ApiProperty({ example: 2 })
  count!: number;
}

export class ReadNotificationDto {
  @ApiProperty({ example: '501' })
  id!: string;

  @ApiProperty({ format: 'date-time' })
  readAt!: string;
}

export class ReadAllNotificationsDto {
  @ApiProperty({ example: 2 })
  updated!: number;
}

export class RegisteredPushTokenDto {
  @ApiProperty({ example: '88' })
  id!: string;

  @ApiProperty({ enum: [1, 2], description: '1 = Android · 2 = iOS' })
  platform!: number;

  @ApiProperty({ example: '12' })
  userDeviceId!: string;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

export class PushTokenRowDto {
  @ApiProperty({ example: '88' })
  id!: string;

  @ApiProperty({ example: 'Ab12Cd34Ef56', description: '12 ตัวท้ายของ token' })
  tokenTail!: string;

  @ApiProperty({ type: Number, enum: [1, 2], nullable: true, description: '1 Android · 2 iOS' })
  platform!: number | null;

  @ApiProperty({ type: String, nullable: true })
  userDeviceId!: string | null;

  @ApiProperty()
  isRevoked!: boolean;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  lastUsedAt!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

export class PushTokenListDto {
  @ApiProperty({ type: () => [PushTokenRowDto] })
  data!: PushTokenRowDto[];
}
