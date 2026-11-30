import { INestApplication, Logger } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { corsOrigins } from '../common/config/cors';
import { resolveTrustProxy } from '../common/config/trust-proxy';
import { applyHttpBasics } from '../common/http/apply-http-basics';
import { isSwaggerEnabled, setupSwagger } from './swagger';

export async function configureApp(app: INestApplication): Promise<void> {
  const trustProxy = resolveTrustProxy(process.env);
  if (trustProxy.error) Logger.error(trustProxy.error, 'Bootstrap');
  (app as NestExpressApplication).set('trust proxy', trustProxy.value);

  app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));

  app.enableCors({
    origin: corsOrigins(),
    credentials: true,
    exposedHeaders: ['Content-Disposition', 'X-Correlation-Id'],
  });

  applyHttpBasics(app);
  if (isSwaggerEnabled(process.env)) setupSwagger(app);
  return Promise.resolve();
}
