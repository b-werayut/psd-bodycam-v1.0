import { ApiProperty } from '@nestjs/swagger';

export class CameraGuideTicketDto {
  @ApiProperty({
    example: '/api/camera-guide/open?ticket=Zk3uTn0V…',
    description: 'ต่อกับ host ของระบบแล้วเปิดใน WebView ทันที · ห้ามเก็บไว้ใช้ซ้ำ และห้ามเขียนลง log',
  })
  url!: string;

  @ApiProperty({ example: 60, description: 'url ใช้ได้กี่วินาที' })
  expiresIn!: number;
}
