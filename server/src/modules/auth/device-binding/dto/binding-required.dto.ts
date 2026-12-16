import { ApiProperty } from '@nestjs/swagger';

export class BoundDeviceDto {
  @ApiProperty({ example: '3' })
  id!: string;

  @ApiProperty({ type: String, nullable: true, example: 'Galaxy A54' })
  deviceName!: string | null;

  @ApiProperty({ enum: [1, 2], example: 1, description: '1 Android · 2 iOS' })
  platform!: number;

  @ApiProperty({ type: String, format: 'date-time' })
  boundAt!: string;
}

export class BindingRequiredDto {
  @ApiProperty({ description: 'ส่งต่อให้ POST /auth/device-binding ภายใน 10 นาที' })
  bindingTicket!: string;

  @ApiProperty({ example: 600 })
  expiresIn!: number;

  @ApiProperty({ type: [BoundDeviceDto], description: 'เครื่องที่ผูกอยู่แล้ว · ครบ 2 เครื่องต้องเลือกเครื่องที่จะยกเลิก' })
  boundDevices!: BoundDeviceDto[];

  @ApiProperty({ description: 'บัญชีมี PIN แล้วหรือยัง' })
  pinSet!: boolean;
}
