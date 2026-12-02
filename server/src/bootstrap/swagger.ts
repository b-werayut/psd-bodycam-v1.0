import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

export function isSwaggerEnabled(env: NodeJS.ProcessEnv): boolean {
  const flag = (env.SWAGGER_ENABLED ?? '').trim().toLowerCase();
  if (flag === 'false') return false;
  if (flag === 'true') return true;
  return env.NODE_ENV !== 'production';
}

export function setupSwagger(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle('PSD Body Worn Camera API')
    .setDescription(
      'REST API ของระบบกล้องบันทึกภาพ (Bodycam) — กด Authorize แล้วใส่ access token จาก POST /api/auth/login · ทีมแอป mobile (หัวหน้าทีม) ใช้ tag auth, mobile, streams และ notifications · คู่มือภาษาไทยอยู่ที่ docs/mobile/',
    )
    .setVersion('0.0.1')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/docs', app, document, { jsonDocumentUrl: 'api/docs-json' });
}
