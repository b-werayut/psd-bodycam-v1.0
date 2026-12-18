import { ApiProperty, type ApiPropertyOptions } from '@nestjs/swagger';
import type { DisplayState } from '../../device-status/observation';

export const PLATFORM_STATE_PROPERTY: ApiPropertyOptions = {
  type: String,
  enum: ['online', 'offline', 'unknown'],
  nullable: true,
  description: 'สถานะเปิด / ปิดของกล้อง · null = ไม่มีสิทธิ์ devices:read',
};

export const PLATFORM_STATUS_FETCHED_AT_PROPERTY: ApiPropertyOptions = {
  type: String,
  format: 'date-time',
  nullable: true,
  description: 'เวลาที่ได้สถานะจากระบบกล้อง · null = ระบบกล้องไม่ตอบ ใช้สถานะล่าสุดที่บันทึกไว้ หรือไม่มีสิทธิ์',
};

export class MobileUserDto {
  @ApiProperty({ example: '12' })
  id!: string;

  @ApiProperty({ example: 'teamleader1' })
  username!: string;

  @ApiProperty()
  firstName!: string;

  @ApiProperty()
  lastName!: string;

  @ApiProperty({ type: String, nullable: true, example: 'BK-EMP-0002', description: 'รหัสพนักงานที่ผูกกับใบงาน' })
  employeeRef!: string | null;
}

export class MobileTeamDto {
  @ApiProperty({ example: '7' })
  id!: string;

  @ApiProperty({ example: 'TEAM-DEMO' })
  code!: string;

  @ApiProperty()
  name!: string;
}

export class MobileCameraPositionDto {
  @ApiProperty({ example: 13.7563 })
  lat!: number;

  @ApiProperty({ example: 100.5018 })
  lng!: number;

  @ApiProperty({ type: Number, nullable: true, example: 12.5 })
  speedKph!: number | null;

  @ApiProperty({ type: Number, nullable: true, example: 90 })
  heading!: number | null;

  @ApiProperty({ format: 'date-time', description: 'เวลาของพิกัดนี้ ชื่อเดียวกับ recordedAt ของ gps:batch' })
  recordedAt!: string;
}

export class MobileCameraDto {
  @ApiProperty({ example: '31' })
  deviceId!: string;

  @ApiProperty({ example: '1000027', description: 'ใช้เป็น deviceCode ของ POST /streams/live' })
  deviceCode!: string;

  @ApiProperty({ type: String, nullable: true })
  name!: string | null;

  @ApiProperty({ example: 1 })
  kind!: number;

  @ApiProperty(PLATFORM_STATE_PROPERTY)
  platformState!: DisplayState | null;

  @ApiProperty(PLATFORM_STATUS_FETCHED_AT_PROPERTY)
  platformStatusFetchedAt!: string | null;

  @ApiProperty({
    type: () => MobileCameraPositionDto,
    nullable: true,
    description: 'พิกัดล่าสุดที่ถูกต้องของกล้อง · null = ยังไม่เคยมีพิกัด หรือไม่มีสิทธิ์ tracking:view',
  })
  lastPosition!: MobileCameraPositionDto | null;
}

export class MobileMeDto {
  @ApiProperty({ type: () => MobileUserDto })
  user!: MobileUserDto;

  @ApiProperty({ type: () => MobileTeamDto, nullable: true, description: 'null = ยังไม่ได้เป็นหัวหน้าทีมใด' })
  team!: MobileTeamDto | null;

  @ApiProperty({ type: () => [MobileCameraDto], description: 'กล้องของทีมจากใบงานที่รอเริ่ม / กำลังทำ' })
  cameras!: MobileCameraDto[];
}
