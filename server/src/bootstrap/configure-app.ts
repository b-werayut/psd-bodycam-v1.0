import { Logger } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { corsOrigins } from '../common/config/cors';
import { assertSigningSecrets } from '../common/config/signing-secrets';
import { resolveTrustProxy } from '../common/config/trust-proxy';
import { applyHttpBasics } from '../common/http/apply-http-basics';
import { isSwaggerEnabled, setupSwagger } from './swagger';

export async function configureApp(app: NestExpressApplication): Promise<void> {
  assertSigningSecrets();
  const trustProxy = resolveTrustProxy(process.env);
  if (trustProxy.error) Logger.error(trustProxy.error, 'Bootstrap');
  app.set('trust proxy', trustProxy.value);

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
