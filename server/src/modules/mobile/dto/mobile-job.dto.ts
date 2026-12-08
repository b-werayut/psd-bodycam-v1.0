import { ApiExtraModels, ApiProperty, getSchemaPath } from '@nestjs/swagger';
import type { DisplayState } from '../../device-status/observation';
import { MobileTeamDto, PLATFORM_STATE_PROPERTY, PLATFORM_STATUS_FETCHED_AT_PROPERTY } from './mobile-me.dto';

const WORK_ORDER_STATUS = 'สถานะใบงาน: 6 = รอเริ่ม · 1 = กำลังทำ · 2 = ปิดแล้ว · 3 = ยกเลิก';

export class MobileSiteDto {
  @ApiProperty({ type: String, nullable: true })
  name!: string | null;

  @ApiProperty({ type: String, nullable: true })
  address!: string | null;
}

export class MobileJobCameraDto {
  @ApiProperty({ example: '31' })
  deviceId!: string;

  @ApiProperty({ example: '1000027' })
  deviceCode!: string;

  @ApiProperty({ type: String, nullable: true })
  name!: string | null;
}

export class MobileJobRowDto {
  @ApiProperty({ example: '1042' })
  workOrderId!: string;

  @ApiProperty({ example: 'WO-202612-00042' })
  workOrderNo!: string;

  @ApiProperty({ enum: [1, 2, 3, 6], description: WORK_ORDER_STATUS })
  status!: number;

  @ApiProperty()
  title!: string;

  @ApiProperty({ type: String, nullable: true })
  externalJobNo!: string | null;

  @ApiProperty({ type: String, nullable: true })
  doNo!: string | null;

  @ApiProperty({ type: String, nullable: true })
  shNo!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  plannedStartAt!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  plannedEndAt!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  checkInAt!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  checkOutAt!: string | null;

  @ApiProperty({ type: () => MobileSiteDto, nullable: true })
  site!: MobileSiteDto | null;

  @ApiProperty({ type: () => [MobileJobCameraDto] })
  cameras!: MobileJobCameraDto[];
}

export class MobileJobPageDto {
  @ApiProperty({ type: () => [MobileJobRowDto] })
  data!: MobileJobRowDto[];

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  pageSize!: number;

  @ApiProperty({ example: 2 })
  total!: number;
}

export class MobileBookingSummaryDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ type: String, nullable: true })
  externalJobNo!: string | null;

  @ApiProperty({ type: String, nullable: true })
  doNo!: string | null;

  @ApiProperty({ type: String, nullable: true })
  shNo!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  plannedStartAt!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  plannedEndAt!: string | null;

  @ApiProperty({ type: String, nullable: true })
  siteName!: string | null;

  @ApiProperty({ enum: [false] })
  detail!: false;
}

export class MobileBookingSiteDto {
  @ApiProperty({ type: String, nullable: true })
  name!: string | null;

  @ApiProperty({ type: String, nullable: true })
  address!: string | null;

  @ApiProperty({ type: Number, nullable: true })
  lat!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  lng!: number | null;
}

export class MobileBookingFullDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'BOOKING' })
  sourceSystem!: string;

  @ApiProperty()
  externalJobId!: string;

  @ApiProperty({ type: String, nullable: true })
  externalJobNo!: string | null;

  @ApiProperty({ type: String, nullable: true })
  doNo!: string | null;

  @ApiProperty({ type: String, nullable: true })
  shNo!: string | null;

  @ApiProperty()
  status!: number;

  @ApiProperty({ type: String, nullable: true })
  rawStatus!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  plannedStartAt!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  plannedEndAt!: string | null;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  scheduledDate!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  checkInAt!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  checkOutAt!: string | null;

  @ApiProperty({ type: [String] })
  deviceRefs!: string[];

  @ApiProperty({ type: () => MobileBookingSiteDto })
  site!: MobileBookingSiteDto;

  @ApiProperty({ format: 'date-time' })
  lastSyncedAt!: string;

  @ApiProperty({ enum: [true] })
  detail!: true;
}

export class MobileLeaderDto {
  @ApiProperty({ example: '315' })
  id!: string;

  @ApiProperty()
  name!: string;
}

export class MobileJobDetailCameraDto extends MobileJobCameraDto {
  @ApiProperty({ example: 1 })
  kind!: number;

  @ApiProperty(PLATFORM_STATE_PROPERTY)
  platformState!: DisplayState | null;

  @ApiProperty(PLATFORM_STATUS_FETCHED_AT_PROPERTY)
  platformStatusFetchedAt!: string | null;

  @ApiProperty({ type: [String], enum: ['viewLive'], description: 'viewLive = เปิดภาพสดได้ (POST /streams/live)' })
  availableActions!: 'viewLive'[];
}

export class MobileSessionDto {
  @ApiProperty()
  deviceCode!: string;

  @ApiProperty({ format: 'date-time' })
  startedAt!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  endedAt!: string | null;
}

@ApiExtraModels(MobileBookingFullDto, MobileBookingSummaryDto)
export class MobileJobDetailDto {
  @ApiProperty({ example: '1042' })
  workOrderId!: string;

  @ApiProperty({ example: 'WO-202612-00042' })
  workOrderNo!: string;

  @ApiProperty({ enum: [1, 2, 3, 6], description: WORK_ORDER_STATUS })
  status!: number;

  @ApiProperty()
  title!: string;

  @ApiProperty({
    oneOf: [{ $ref: getSchemaPath(MobileBookingFullDto) }, { $ref: getSchemaPath(MobileBookingSummaryDto) }],
    description: 'detail: true = ข้อมูลงานเต็ม (สิทธิ์ booking:read) · detail: false = แบบสรุป',
  })
  booking!: MobileBookingFullDto | MobileBookingSummaryDto;

  @ApiProperty({ type: () => MobileTeamDto, nullable: true })
  team!: MobileTeamDto | null;

  @ApiProperty({ type: () => MobileLeaderDto, nullable: true })
  leader!: MobileLeaderDto | null;

  @ApiProperty({ type: () => [MobileJobDetailCameraDto] })
  cameras!: MobileJobDetailCameraDto[];

  @ApiProperty({ type: () => [MobileSessionDto], description: 'ช่วงที่กล้องเปิดใช้งานในใบงานนี้ (เริ่ม / จบ)' })
  sessions!: MobileSessionDto[];
}
