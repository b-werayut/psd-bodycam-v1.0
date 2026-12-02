import { ApiProperty } from '@nestjs/swagger';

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

export class MobileCameraDto {
  @ApiProperty({ example: '31' })
  deviceId!: string;

  @ApiProperty({ example: '1000027', description: 'ใช้เป็น deviceCode ของ POST /streams/live' })
  deviceCode!: string;

  @ApiProperty({ type: String, nullable: true })
  name!: string | null;

  @ApiProperty({ example: 1 })
  kind!: number;
}

export class MobileMeDto {
  @ApiProperty({ type: () => MobileUserDto })
  user!: MobileUserDto;

  @ApiProperty({ type: () => MobileTeamDto, nullable: true, description: 'null = ยังไม่ได้เป็นหัวหน้าทีมใด' })
  team!: MobileTeamDto | null;

  @ApiProperty({ type: () => [MobileCameraDto], description: 'กล้องของทีมจากใบงานที่รอเริ่ม / กำลังทำ' })
  cameras!: MobileCameraDto[];
}
