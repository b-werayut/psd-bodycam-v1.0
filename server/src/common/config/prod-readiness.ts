import { readBookingInboundConfig } from '../../modules/booking-integration/inbound/booking-inbound.config';
import { INITIAL_ADMIN_ENV, readInitialAdminEnv } from '../../db/initial-admin-env';
import { resolveFcmCredentials } from '../push/fcm-credentials';
import { pushDriver } from '../push/push.module';
import { isPlaceholder, PLACEHOLDER_REASON } from './placeholder';
import { resolveTrustProxy } from './trust-proxy';
import {
  REFRESH_TTL_ENV_DEVICE,
  REFRESH_TTL_ENV_WEB,
  resolveRefreshTtl,
} from './refresh-ttl';
import { itemAt } from '../validation/present';
import { errorMessage } from '../errors/describe-error';

export type ReadinessLevel = 'pass' | 'warn' | 'fail';

export type ReadinessCheck = {
  id: string;
  level: ReadinessLevel;
  message: string;
};

const MIN_SECRET_LENGTH = 32;

const has = (value: string | undefined): boolean => (value ?? '').trim().length > 0;

function checkCors(env: NodeJS.ProcessEnv): ReadinessCheck {
  const raw = (env.CORS_ORIGINS ?? '').trim();
  if (!raw) {
    return {
      id: 'CORS_ORIGINS',
      level: 'fail',
      message: 'not set, so the system falls back to the dev value (localhost) and the real web app cannot call the API',
    };
  }
  if (raw.split(',').some((o) => o.trim() === '*')) {
    return {
      id: 'CORS_ORIGINS',
      level: 'fail',
      message: '`*` is not allowed because the refresh token is an httpOnly cookie that needs credentials:true, which does not work with a wildcard',
    };
  }
  const insecure = raw
    .split(',')
    .map((o) => o.trim())
    .filter((o) => o.startsWith('http://') && !o.includes('localhost') && !o.includes('127.0.0.1'));
  if (insecure.length > 0) {
    return {
      id: 'CORS_ORIGINS',
      level: 'warn',
      message: `origins on http: ${insecure.join(', ')}. Without HTTPS the browser blocks navigator.geolocation system-wide, so check-in has no coordinates`,
    };
  }
  return { id: 'CORS_ORIGINS', level: 'pass', message: raw };
}

function checkCookieSameSite(env: NodeJS.ProcessEnv): ReadinessCheck {
  const raw = (env.COOKIE_SAMESITE ?? '').trim().toLowerCase();

  if (raw && !['lax', 'none', 'strict'].includes(raw)) {
    return {
      id: 'COOKIE_SAMESITE',
      level: 'fail',
      message: `value '${raw}' is invalid because only lax, none or strict is accepted. The system falls back to lax, which may not be what you want`,
    };
  }

  if (raw === 'none') {
    return {
      id: 'COOKIE_SAMESITE',
      level: 'warn',
      message:
        "none means the cookie becomes third-party. Safari blocks it by default, Chrome is phasing it out, and iPhones are the field crew's main devices. If the web app and the API can move under the same parent domain, use lax instead",
    };
  }

  if (raw === 'strict') {
    return {
      id: 'COOKIE_SAMESITE',
      level: 'warn',
      message: 'strict means the cookie is not sent when the user arrives from an external link, including links in notification emails',
    };
  }

  return {
    id: 'COOKIE_SAMESITE',
    level: 'pass',
    message: 'lax works for the same origin and for sibling subdomains under the same parent domain',
  };
}

function checkTrustProxy(env: NodeJS.ProcessEnv): ReadinessCheck {
  const { value, error } = resolveTrustProxy(env);
  if (error) return { id: 'TRUST_PROXY', level: 'fail', message: error };
  if (value === false) {
    return {
      id: 'TRUST_PROXY',
      level: 'warn',
      message:
        'proxy trust is off, which is correct only when Node receives requests directly from the internet. With nginx in front, req.ip is the proxy IP on every request, so AuditLogs.IpAddress is the same everywhere and everyone shares the per-IP quota',
    };
  }
  return {
    id: 'TRUST_PROXY',
    level: 'pass',
    message: `${Array.isArray(value) ? value.join(', ') : value}, which must match the real number of proxy hops`,
  };
}

const WEB_REFRESH_TTL_WARN_HOURS = 24;

function checkRefreshTtl(env: NodeJS.ProcessEnv): ReadinessCheck[] {
  const { webHours, deviceHours, warnings } = resolveRefreshTtl(env);
  const checks: ReadinessCheck[] = [];

  if (warnings.length) {
    checks.push({ id: REFRESH_TTL_ENV_WEB, level: 'warn', message: warnings.join('. ') });
  } else if (webHours > WEB_REFRESH_TTL_WARN_HOURS) {
    checks.push({
      id: REFRESH_TTL_ENV_WEB,
      level: 'warn',
      message: `${webHours} h for the "web" session, which has no device registry to revoke per device. Only a password reset revokes it, and that signs out every device of that user. Shared machines stay logged in this long. To keep the mobile app logged in longer, set ${REFRESH_TTL_ENV_DEVICE} instead`,
    });
  } else {
    checks.push({
      id: REFRESH_TTL_ENV_WEB,
      level: 'pass',
      message: `${webHours} h for web, used by both the cookie and the RefreshTokens row`,
    });
  }

  checks.push({
    id: REFRESH_TTL_ENV_DEVICE,
    level: 'pass',
    message: `${deviceHours} h for mobile app sessions on a registered device. A user revokes a device from the app, and an admin suspends the account`,
  });

  return checks;
}

function checkAzureAd(env: NodeJS.ProcessEnv): ReadinessCheck[] {
  const passwordOn = (env.AUTH_PASSWORD_LOGIN_ENABLED ?? 'true').trim().toLowerCase() !== 'false';
  const tenant = (env.AZURE_AD_TENANT_ID ?? '').trim();
  const client = (env.AZURE_AD_CLIENT_ID ?? '').trim();

  if (!tenant && !client) {
    return [
      {
        id: 'AZURE_AD_*',
        level: passwordOn ? 'warn' : 'fail',
        message: passwordOn
          ? 'not set, so the corporate-account sign-in button is hidden and only username + password is left'
          : 'SSO is not set and password login is disabled too, so there is no way to sign in',
      },
    ];
  }
  const guid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const bad = [
    !tenant ? 'AZURE_AD_TENANT_ID (not set)' : null,
    !client ? 'AZURE_AD_CLIENT_ID (not set)' : null,
    tenant && !guid.test(tenant) ? 'AZURE_AD_TENANT_ID (not a GUID)' : null,
    client && !guid.test(client) ? 'AZURE_AD_CLIENT_ID (not a GUID)' : null,
  ].filter(Boolean);

  if (bad.length > 0) {
    return [{ id: 'AZURE_AD_*', level: 'fail', message: `invalid configuration: ${bad.join(', ')}` }];
  }
  return [{ id: 'AZURE_AD_*', level: 'pass', message: `tenant ${tenant}` }];
}

function checkDss(env: NodeJS.ProcessEnv): ReadinessCheck[] {
  const driver = (env.DSS_DRIVER ?? '').trim().toLowerCase();
  const checks: ReadinessCheck[] = [
    driver === 'dss'
      ? { id: 'DSS_DRIVER', level: 'pass', message: 'dss' }
      : {
          id: 'DSS_DRIVER',
          level: 'fail',
          message: `'${driver || '(not set = mock)'}', but production must be dss or the whole system uses simulated cameras`,
        },
  ];
  checks.push(
    has(env.DSS_BASE_URL)
      ? { id: 'DSS_BASE_URL', level: 'pass', message: 'set' }
      : { id: 'DSS_BASE_URL', level: 'fail', message: 'not set, so positions, status and the camera list cannot be fetched' },
  );
  const key = (env.DSS_API_KEY ?? '').trim();
  if (!key) checks.push({ id: 'DSS_API_KEY', level: 'fail', message: 'not set, so psd-bwc-dss-services answers 401 to every request' });
  else if (key.length < MIN_SECRET_LENGTH) {
    checks.push({
      id: 'DSS_API_KEY',
      level: 'warn',
      message: `shorter than ${MIN_SECRET_LENGTH} characters, and this key signs the JWT on every request to DSS`,
    });
  } else checks.push({ id: 'DSS_API_KEY', level: 'pass', message: `${key.length} characters` });
  return checks;
}

function checkBookingInbound(env: NodeJS.ProcessEnv): ReadinessCheck {
  let secrets: string[];
  try {
    secrets = readBookingInboundConfig(env).secrets;
  } catch (err) {
    return { id: 'BOOKING_INBOUND_SECRETS', level: 'fail', message: errorMessage(err) };
  }
  if (secrets.length === 0) {
    return { id: 'BOOKING_INBOUND_SECRETS', level: 'warn', message: 'the work-order inbound endpoint is disabled and answers 401 to every request' };
  }
  const short = secrets.findIndex((s) => s.length < MIN_SECRET_LENGTH);
  if (short >= 0) {
    return {
      id: 'BOOKING_INBOUND_SECRETS',
      level: 'fail',
      message: `BOOKING_INBOUND_SECRETS value #${short + 1} has ${itemAt(secrets, short).length} characters but needs at least ${MIN_SECRET_LENGTH} random characters`,
    };
  }
  return { id: 'BOOKING_INBOUND_SECRETS', level: 'pass', message: `set (${secrets.length} values)` };
}

function checkInitialAdmin(env: NodeJS.ProcessEnv): ReadinessCheck | null {
  const id = 'INITIAL_ADMIN_*';
  try {
    const request = readInitialAdminEnv(env);
    if (!request) return null;
    return {
      id,
      level: 'warn',
      message: `${INITIAL_ADMIN_ENV.password} is set, so the api creates SUPER_ADMIN '${request.input.username}' at start only while no SUPER_ADMIN exists. Remove it once that account can sign in`,
    };
  } catch (err) {
    return { id, level: 'fail', message: `${errorMessage(err)}, so the api will not start` };
  }
}

function checkPlaceholders(env: NodeJS.ProcessEnv): ReadinessCheck[] {
  return Object.entries(env)
    .filter(([, value]) => isPlaceholder(value))
    .map(([id]) => ({ id, level: 'fail', message: PLACEHOLDER_REASON }));
}

export function checkProdEnv(env: NodeJS.ProcessEnv): ReadinessCheck[] {
  const placeholders = checkPlaceholders(env);
  const placeholderIds = new Set(placeholders.map((check) => check.id));
  return [...checkValues(env).filter((check) => !placeholderIds.has(check.id)), ...placeholders];
}

function checkValues(env: NodeJS.ProcessEnv): ReadinessCheck[] {
  const checks: ReadinessCheck[] = [];

  checks.push(
    env.NODE_ENV === 'production'
      ? { id: 'NODE_ENV', level: 'pass', message: 'production' }
      : {
          id: 'NODE_ENV',
          level: 'warn',
          message: `is '${env.NODE_ENV ?? '(not set)'}' but should be production, which turns off verbose logging and makes Nest use production mode`,
        },
  );

  checks.push(
    has(env.DATABASE_URL)
      ? { id: 'DATABASE_URL', level: 'pass', message: 'set' }
      : { id: 'DATABASE_URL', level: 'fail', message: 'not set, so the process cannot boot' },
  );

  const jwt = (env.JWT_ACCESS_SECRET ?? '').trim();
  if (!jwt) {
    checks.push({ id: 'JWT_ACCESS_SECRET', level: 'fail', message: 'not set' });
  } else if (jwt.length < MIN_SECRET_LENGTH) {
    checks.push({
      id: 'JWT_ACCESS_SECRET',
      level: 'fail',
      message: `${jwt.length} characters but needs at least ${MIN_SECRET_LENGTH} random characters`,
    });
  } else {
    checks.push({ id: 'JWT_ACCESS_SECRET', level: 'pass', message: `${jwt.length} characters` });
  }

  checks.push(checkCors(env));

  checks.push(
    env.COOKIE_SECURE === 'true'
      ? { id: 'COOKIE_SECURE', level: 'pass', message: 'true' }
      : {
          id: 'COOKIE_SECURE',
          level: 'fail',
          message: 'must be true on HTTPS, or the refresh cookie can be sent over http',
        },
  );

  checks.push(checkCookieSameSite(env));
  checks.push(checkTrustProxy(env));
  checks.push(...checkRefreshTtl(env));

  checks.push(
    has(env.REDIS_URL)
      ? { id: 'REDIS_URL', level: 'pass', message: 'set' }
      : {
          id: 'REDIS_URL',
          level: 'fail',
          message: 'not set, so positions and alerts from the worker are saved to the DB but never pushed to screens, and export jobs stay Queued forever',
        },
  );

  checks.push(...checkAzureAd(env));
  checks.push(...checkDss(env));
  checks.push(checkBookingInbound(env));
  checks.push(checkPush(env));
  if (has(env.SEED_DEMO_PASSWORD)) {
    checks.push({
      id: 'SEED_DEMO_PASSWORD',
      level: 'fail',
      message: 'must not be set in production because it is the demo account password that only db:seed uses in dev',
    });
  }
  const initialAdmin = checkInitialAdmin(env);
  if (initialAdmin) checks.push(initialAdmin);

  return checks;
}

function checkPush(env: NodeJS.ProcessEnv): ReadinessCheck {
  const id = 'PUSH_PROVIDER_DRIVER';
  if (pushDriver(env) !== 'fcm') return { id, level: 'warn', message: 'push notifications are not delivered (driver mock)' };
  try {
    const { projectId } = resolveFcmCredentials(env);
    return { id, level: 'pass', message: `fcm (project ${projectId})` };
  } catch (err) {
    return { id, level: 'fail', message: errorMessage(err) };
  }
}

export function summarizeReadiness(checks: ReadinessCheck[]): {
  ok: boolean;
  fail: number;
  warn: number;
  pass: number;
} {
  const count = (level: ReadinessLevel) => checks.filter((c) => c.level === level).length;
  const fail = count('fail');
  return { ok: fail === 0, fail, warn: count('warn'), pass: count('pass') };
}
