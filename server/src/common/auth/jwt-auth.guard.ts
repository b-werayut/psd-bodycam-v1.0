import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { deviceRevoked } from '../../modules/auth/tokens.service';
import { AppException } from '../errors/app-exception';
import { getContext } from '../context/request-context';
import { bearerToken, verifyAccessToken } from './access-token';
import { activeAccountAccess } from './account-access';
import type { AuthUser } from './auth-user';
import { devicePinLocked, deviceSessionRevoked, deviceSessionState } from './device-session';
import { isTeamScoped } from './permission-catalog';
import { IS_PUBLIC_KEY } from './public.decorator';
import { ssoVersionMatches } from './sso-session';
import { tokenIds } from './token-ids';

const sessionInvalid = () =>
  new AppException(401, 'UNAUTHORIZED', 'การเข้าสู่ระบบหมดอายุหรือไม่ถูกต้อง ให้เข้าสู่ระบบใหม่');

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const token = bearerToken(req.headers);
    if (token === null) throw new AppException(401, 'UNAUTHORIZED', 'ยังไม่ได้เข้าสู่ระบบ');
    const payload = await verifyAccessToken(token);
    if (!payload) throw sessionInvalid();
    const { userId, userDeviceId } = tokenIds(payload);
    if (userDeviceId !== null) {
      const state = await deviceSessionState(this.db, userId, userDeviceId, payload.deviceSessionVersion ?? 0);
      if (state.kind === 'locked') throw devicePinLocked();
      if (state.kind === 'stale') throw deviceSessionRevoked();
      if (state.kind === 'revoked') throw deviceRevoked();
    }
    const account = await activeAccountAccess(this.db, userId);
    if (!account) throw sessionInvalid();
    if (userDeviceId !== null && !isTeamScoped(account.roleCode)) throw deviceRevoked();
    if (!ssoVersionMatches(account.ssoEnabled, account.ssoVersion, payload.ssoVersion)) {
      throw new AppException(401, 'SSO_SESSION_REVOKED', 'การเข้าใช้ผ่าน Microsoft ถูกยกเลิก กรุณาเข้าสู่ระบบใหม่');
    }

    const user: AuthUser = {
      id: userId,
      username: account.username,
      roleId: account.roleId,
      roleCode: account.roleCode,
      permissions: account.permissions,
      userDeviceId,
      ...(userDeviceId !== null ? { userDeviceSessionVersion: payload.deviceSessionVersion ?? 0 } : {}),
    };
    req.user = user;
    const store = getContext();
    if (store) {
      store.userId = user.id;
      store.user = user;
    }
    return true;
  }
}
