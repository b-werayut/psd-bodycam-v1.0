import type { UserDeviceId, UserId } from '../../db/ids';
import type { JwtPayload } from './auth-user';

export type TokenIds = { userId: UserId; userDeviceId: UserDeviceId | null };

export function tokenIds(payload: Pick<JwtPayload, 'sub' | 'did'>): TokenIds {
  return { userId: BigInt(payload.sub), userDeviceId: payload.did ? BigInt(payload.did) : null };
}
