import type { UserId } from '../../db/ids';

export type RateLimitName =
  | 'auth-login'
  | 'auth-sso'
  | 'auth-refresh'
  | 'auth-self-service'
  | 'auth-pin'
  | 'auth-binding'
  | 'auth-setup'
  | 'auth-setup-request'
  | 'booking-inbound'
  | 'evidence-export'
  | 'evidence-download'
  | 'gps-export'
  | 'gps-download';

export type RateLimitSpec = { limit: number; windowSeconds: number; keyBy?: 'ip' | 'user' };

const MINUTE = 60;
const HOUR = 3600;

const SPECS: Record<RateLimitName, (env: NodeJS.ProcessEnv) => RateLimitSpec> = {
  'auth-login': (env) => ({ limit: positiveInt(env.AUTH_LOGIN_RATE_LIMIT_PER_MIN, 60), windowSeconds: MINUTE }),
  'auth-sso': (env) => ({ limit: positiveInt(env.AUTH_SSO_RATE_LIMIT_PER_MIN, 60), windowSeconds: MINUTE }),
  'auth-refresh': (env) => ({ limit: positiveInt(env.AUTH_REFRESH_RATE_LIMIT_PER_MIN, 120), windowSeconds: MINUTE }),
  'auth-self-service': (env) => ({ limit: positiveInt(env.AUTH_SELF_SERVICE_RATE_LIMIT_PER_HOUR, 10), windowSeconds: HOUR }),
  'auth-pin': (env) => ({ limit: positiveInt(env.AUTH_PIN_RATE_LIMIT_PER_MIN, 30), windowSeconds: MINUTE }),
  'auth-binding': (env) => ({ limit: positiveInt(env.AUTH_BINDING_RATE_LIMIT_PER_MIN, 60), windowSeconds: MINUTE }),
  'auth-setup': (env) => ({ limit: positiveInt(env.AUTH_SETUP_RATE_LIMIT_PER_HOUR, 10), windowSeconds: HOUR }),
  'auth-setup-request': (env) => ({ limit: positiveInt(env.AUTH_SETUP_REQUEST_RATE_LIMIT_PER_HOUR, 5), windowSeconds: HOUR }),
  'booking-inbound': (env) => ({ limit: positiveInt(env.BOOKING_INBOUND_RATE_LIMIT_PER_MIN, 600), windowSeconds: MINUTE }),
  'evidence-export': (env) => ({ limit: positiveInt(env.EVIDENCE_EXPORT_RATE_LIMIT_PER_HOUR, 30), windowSeconds: HOUR, keyBy: 'user' }),
  'evidence-download': (env) => ({ limit: positiveInt(env.EVIDENCE_DOWNLOAD_RATE_LIMIT_PER_MIN, 60), windowSeconds: MINUTE }),
  'gps-export': (env) => ({ limit: positiveInt(env.GPS_EXPORT_RATE_LIMIT_PER_HOUR, 10), windowSeconds: HOUR, keyBy: 'user' }),
  'gps-download': (env) => ({ limit: positiveInt(env.GPS_DOWNLOAD_RATE_LIMIT_PER_MIN, 60), windowSeconds: MINUTE }),
};

export function rateLimitSpec(name: RateLimitName, env: NodeJS.ProcessEnv): RateLimitSpec {
  return SPECS[name](env);
}

export function rateLimitKey(name: RateLimitName, ip: string | undefined, userId?: UserId): string {
  if (userId !== undefined) return `${name}:user:${userId}`;
  return `${name}:ip:${ip || 'unknown'}`;
}

function positiveInt(raw: string | undefined, fallback: number): number {
  const n = Number((raw ?? '').trim());
  return Number.isSafeInteger(n) && n > 0 ? n : fallback;
}
