import 'dotenv/config';
import 'reflect-metadata';
import { installBigIntJson } from '../common/bigint-json';
import { redact, resolveTestDbTarget } from './test-db-url';

const target = resolveTestDbTarget();
process.env.DATABASE_URL = target.url;

installBigIntJson();

process.env.DSS_DRIVER = 'mock';
delete process.env.DSS_MOCK_DEVICES;
process.env.SESSION_SWEEP_ENABLED = 'false';

process.env.AUTH_PASSWORD_LOGIN_ENABLED = 'true';
process.env.AZURE_AD_TENANT_ID = '11111111-2222-3333-4444-555555555555';
process.env.AZURE_AD_CLIENT_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';

for (const key of [
  'AUTH_LOGIN_RATE_LIMIT_PER_MIN',
  'AUTH_SSO_RATE_LIMIT_PER_MIN',
  'AUTH_REFRESH_RATE_LIMIT_PER_MIN',
  'AUTH_SELF_SERVICE_RATE_LIMIT_PER_HOUR',
  'AUTH_PIN_RATE_LIMIT_PER_MIN',
  'AUTH_BINDING_RATE_LIMIT_PER_MIN',
  'AUTH_SETUP_RATE_LIMIT_PER_HOUR',
  'AUTH_SETUP_REQUEST_RATE_LIMIT_PER_HOUR',
  'WEBHOOK_RATE_LIMIT_PER_MIN',
  'BOOKING_INBOUND_RATE_LIMIT_PER_MIN',
]) {
  process.env[key] = '100000';
}

process.env.BOOKING_INBOUND_SECRETS = 'test-secret-1,test-secret-2';
process.env.JWT_ACCESS_SECRET ||= 'int-test-only-jwt-secret-0123456789abcdef';

if (process.env.VITEST_INT_VERBOSE) {
  console.log(`[int-test] DATABASE_URL = ${redact(target.url)}`);
}
