import type { IncomingHttpHeaders } from 'node:http';
import { errors, jwtVerify, SignJWT } from 'jose';
import type { UserId } from '../../db/ids';
import { isBigIntId } from '../pipes/bigint-id';
import type { JwtPayload } from './auth-user';
import { isPermissionCode, isRoleCode } from './permission-catalog';
import { present } from '../validation/present';

const DEV_FALLBACK_SECRET = 'dev-insecure-jwt-secret-change-me';
const DEFAULT_TTL = '15m';

export function accessTokenSecret(env: NodeJS.ProcessEnv = process.env): string {
  const secret = (env.JWT_ACCESS_SECRET ?? '').trim();
  if (secret) return secret;
  if (env.NODE_ENV === 'production') {
    throw new Error('JWT_ACCESS_SECRET is not set. Production requires a random value of at least 32 characters');
  }
  return DEV_FALLBACK_SECRET;
}

const key = (env: NodeJS.ProcessEnv) => new TextEncoder().encode(accessTokenSecret(env));

export function signAccessToken(
  payload: JwtPayload,
  env: NodeJS.ProcessEnv = process.env,
  now: Date = new Date(),
): Promise<string> {
  const issuedAt = Math.floor(now.getTime() / 1000);
  const { sub, ...claims } = payload;
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(sub)
    .setIssuedAt(issuedAt)
    .setExpirationTime(expiry(issuedAt, env.ACCESS_TOKEN_TTL))
    .sign(key(env));
}

export async function verifyAccessToken(
  token: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<JwtPayload | null> {
  try {
    const { payload } = await jwtVerify(token, key(env), { algorithms: ['HS256'] });
    if (typeof payload.sub !== 'string') return null;
    const roleCode = payload.roleCode === 'SUPERADMIN' ? 'SUPER_ADMIN'
      : payload.roleCode === 'TEAMLEADER' ? 'TEAM_LEADER' : payload.roleCode;
    if (!isRoleCode(roleCode)) return null;
    return {
      sub: payload.sub,
      username: String(payload.username),
      roleId: String(payload.roleId),
      roleCode,
      permissions: Array.isArray(payload.permissions) ? payload.permissions.filter(isPermissionCode) : [],
      ...(typeof payload.did === 'string' ? { did: payload.did } : {}),
      ...(typeof payload.deviceSessionVersion === 'number' && Number.isSafeInteger(payload.deviceSessionVersion) && payload.deviceSessionVersion >= 0
        ? { deviceSessionVersion: payload.deviceSessionVersion } : {}),
      ...(payload.ssoVersion === null || (typeof payload.ssoVersion === 'number' && Number.isInteger(payload.ssoVersion) && payload.ssoVersion >= 0)
        ? { ssoVersion: payload.ssoVersion } : {}),
    };
  } catch {
    return null;
  }
}

export function bearerToken(headers: IncomingHttpHeaders): string | null {
  const header = headers.authorization;
  return header?.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : null;
}

export async function accessTokenOwner(token: string, env: NodeJS.ProcessEnv = process.env): Promise<UserId | null> {
  const subject = await signedSubject(token, env);
  return isBigIntId(subject) ? BigInt(subject) : null;
}

async function signedSubject(token: string, env: NodeJS.ProcessEnv): Promise<string | undefined> {
  try {
    return (await jwtVerify(token, key(env), { algorithms: ['HS256'] })).payload.sub;
  } catch (error) {
    return error instanceof errors.JWTExpired ? error.payload.sub : undefined;
  }
}

const UNIT_SECONDS: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 };

function expiry(issuedAt: number, raw: string | undefined): number {
  const match = /^(\d+)\s*([smhd]?)$/.exec((raw ?? DEFAULT_TTL).trim());
  const seconds = match ? Number(match[1]) * present(UNIT_SECONDS[match[2] || 's'], 'token lifetime unit') : 15 * 60;
  return issuedAt + (seconds > 0 ? seconds : 15 * 60);
}
