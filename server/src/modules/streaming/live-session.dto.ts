import { ApiProperty } from '@nestjs/swagger';

export class LiveDeviceDto {
  @ApiProperty({ example: '41' })
  id!: string;

  @ApiProperty({ example: '1000027' })
  deviceCode!: string;

  @ApiProperty({ example: 'กล้องทีม A' })
  deviceName!: string;
}

export class LiveSessionDto {
  @ApiProperty({ description: 'ใช้ปิดภาพด้วย POST /api/streams/{token}/stop' })
  sessionToken!: string;

  @ApiProperty({ example: 1, description: '1 HLS' })
  protocol!: number;

  @ApiProperty({ type: LiveDeviceDto })
  device!: LiveDeviceDto;

  @ApiProperty({ example: 1 })
  channel!: number;

  @ApiProperty({ description: 'URL ของ HLS playlist (.m3u8) ผ่านระบบนี้ เปิดได้โดยไม่ต้องใส่ Authorization' })
  playbackUrl!: string;

  @ApiProperty({ example: 300, description: 'ไม่มีการดึง segment นานเท่านี้ (วินาที) ระบบจะปิด session เอง' })
  idleTimeoutSeconds!: number;
}

export class StopStreamDto {
  @ApiProperty({ example: true })
  success!: true;
}
