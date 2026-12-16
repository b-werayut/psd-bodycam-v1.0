import { applyDecorators } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional, ApiResponse } from '@nestjs/swagger';

export class ErrorResponseDto {
  @ApiProperty({ example: 404 })
  statusCode!: number;

  @ApiProperty({ example: 'NOT_FOUND', description: 'รหัสข้อผิดพลาดสำหรับโค้ด (คงที่ ใช้ตัดสินใจในแอปได้)' })
  code!: string;

  @ApiProperty({ example: 'ไม่พบใบงาน', description: 'ข้อความภาษาไทยสำหรับแสดงผู้ใช้' })
  message!: string;

  @ApiPropertyOptional({ type: 'object', additionalProperties: true, description: 'รายละเอียดเพิ่มเติม (เช่น ช่องที่ไม่ผ่าน validation)' })
  details?: object;

  @ApiProperty({ example: '6f1c2a9e-4b1d-4a57-9d0e-2f1f3c0b8a11', description: 'ใช้แจ้งทีมระบบเพื่อค้น log' })
  correlationId!: string;
}

export type ErrorStatus = 400 | 401 | 403 | 404 | 409 | 410 | 423 | 429 | 502;

export function ApiErrorResponses(errors: Partial<Record<ErrorStatus, string>>): MethodDecorator & ClassDecorator {
  return applyDecorators(
    ...Object.entries(errors).map(([status, description]) =>
      ApiResponse({ status: Number(status), description, type: ErrorResponseDto }),
    ),
  );
}
