type Env = Record<string, string | undefined>;

type DssOptions = {
  timeoutMs: number;
  mockDevices: number;
};

export type DssHttpConfig = DssOptions & { driver: 'dss'; baseUrl: string; apiKey: string };
export type DssConfig = DssHttpConfig | (DssOptions & { driver: 'mock'; baseUrl: string | null; apiKey: string | null });

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MOCK_DEVICES = 100;

function intEnv(env: Env, key: string, fallback: number, min: number, max: number): number {
  const raw = env[key]?.trim();
  if (!raw) return fallback;
  if (!/^\d+$/.test(raw) || Number(raw) < min || Number(raw) > max) {
    throw new Error(`env ${key}='${raw}' is invalid because it must be an integer from ${min} to ${max}`);
  }
  return Number(raw);
}

export function readDssConfig(env: Env): DssConfig {
  const driverRaw = (env.DSS_DRIVER ?? '').trim().toLowerCase() || 'mock';
  if (driverRaw !== 'dss' && driverRaw !== 'mock') {
    throw new Error(`env DSS_DRIVER='${driverRaw}' is invalid because only dss or mock is accepted`);
  }
  const timeoutMs = intEnv(env, 'DSS_TIMEOUT_MS', DEFAULT_TIMEOUT_MS, 1000, 60_000);
  const mockDevices = intEnv(env, 'DSS_MOCK_DEVICES', DEFAULT_MOCK_DEVICES, 1, 1000);
  const baseUrl = (env.DSS_BASE_URL ?? '').trim().replace(/\/+$/, '') || null;
  const apiKey = (env.DSS_API_KEY ?? '').trim() || null;

  if (driverRaw === 'mock') return { driver: driverRaw, baseUrl, apiKey, timeoutMs, mockDevices };

  if (!baseUrl) throw new Error('DSS_DRIVER=dss but env DSS_BASE_URL, the host:port of psd-bwc-dss-services, is not set');
  if (!apiKey) throw new Error('DSS_DRIVER=dss but env DSS_API_KEY, the API_SECRET_KEY of psd-bwc-dss-services, is not set');
  try {
    const url = new URL(baseUrl);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('protocol');
  } catch {
    throw new Error(`env DSS_BASE_URL='${baseUrl.slice(0, 120)}' is not a valid http(s) URL`);
  }

  return { driver: driverRaw, baseUrl, apiKey, timeoutMs, mockDevices };
}
