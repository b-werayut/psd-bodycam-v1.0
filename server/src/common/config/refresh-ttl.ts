export const REFRESH_TTL_ENV_WEB = 'REFRESH_TOKEN_TTL_HOURS';
export const REFRESH_TTL_ENV_DEVICE = 'REFRESH_TOKEN_TTL_HOURS_DEVICE';

export const DEFAULT_REFRESH_TTL_HOURS = 8;
export const DEFAULT_DEVICE_REFRESH_TTL_HOURS = 720;

export interface RefreshTtlPlan {
  webHours: number;
  deviceHours: number;
  warnings: string[];
}

type ParsedHours = number | 'unset' | 'invalid';

function parseHours(raw: string | undefined): ParsedHours {
  const text = (raw ?? '').trim();
  if (!text) return 'unset';
  const hours = Number(text);
  if (!Number.isFinite(hours) || hours <= 0) return 'invalid';
  return hours;
}

export function resolveRefreshTtl(env: NodeJS.ProcessEnv): RefreshTtlPlan {
  const warnings: string[] = [];

  const web = parseHours(env[REFRESH_TTL_ENV_WEB]);
  const webHours = typeof web === 'number' ? web : DEFAULT_REFRESH_TTL_HOURS;
  if (web === 'invalid') {
    warnings.push(
      `${REFRESH_TTL_ENV_WEB}='${env[REFRESH_TTL_ENV_WEB]}' is invalid, so ${DEFAULT_REFRESH_TTL_HOURS} hours is used. It must be a number of hours greater than 0`,
    );
  }

  const device = parseHours(env[REFRESH_TTL_ENV_DEVICE]);
  const deviceHours = typeof device === 'number' ? device : DEFAULT_DEVICE_REFRESH_TTL_HOURS;
  if (device === 'invalid') {
    warnings.push(
      `${REFRESH_TTL_ENV_DEVICE}='${env[REFRESH_TTL_ENV_DEVICE]}' is invalid, so ${DEFAULT_DEVICE_REFRESH_TTL_HOURS} hours is used. It must be a number of hours greater than 0`,
    );
  }

  if (typeof device === 'number' && device < webHours) {
    warnings.push(
      `${REFRESH_TTL_ENV_DEVICE} (${device} h) is shorter than ${REFRESH_TTL_ENV_WEB} (${webHours} h) but should be longer. Check whether the values were swapped`,
    );
  }

  return { webHours, deviceHours, warnings };
}

export function webRefreshTtlHours(env: NodeJS.ProcessEnv): number {
  return resolveRefreshTtl(env).webHours;
}

export function refreshTtlMs(
  env: NodeJS.ProcessEnv,
  registeredDevice: boolean,
): number {
  const plan = resolveRefreshTtl(env);
  return (registeredDevice ? plan.deviceHours : plan.webHours) * 3600 * 1000;
}
