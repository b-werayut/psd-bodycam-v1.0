import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB } from '../../db/db.types';
import { deviceRevoked } from '../../modules/auth/tokens.service';
import { AppException } from '../errors/app-exception';
import { getContext } from '../context/request-context';
import { verifyAccessToken } from './access-token';
import type { AuthUser } from './auth-user';
import { devicePinLocked, deviceSessionRevoked, deviceSessionState } from './device-session';
import { IS_PUBLIC_KEY } from './public.decorator';
import { ssoSessionActive } from './sso-session';
import { tokenIds } from './token-ids';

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
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      throw new AppException(401, 'UNAUTHORIZED', 'ยังไม่ได้เข้าสู่ระบบ');
    }
    const payload = await verifyAccessToken(header.slice(7).trim());
    if (!payload) {
      throw new AppException(401, 'UNAUTHORIZED', 'การเข้าสู่ระบบหมดอายุหรือไม่ถูกต้อง ให้เข้าสู่ระบบใหม่');
    }
    const { userId, userDeviceId } = tokenIds(payload);
    if (userDeviceId !== null) {
      const state = await deviceSessionState(this.db, userId, userDeviceId, payload.deviceSessionVersion ?? 0);
      if (state.kind === 'locked') throw devicePinLocked();
      if (state.kind === 'stale') throw deviceSessionRevoked();
      if (state.kind === 'revoked') throw deviceRevoked();
    }
    if (!(await ssoSessionActive(this.db, userId, payload.ssoVersion))) {
      throw new AppException(401, 'SSO_SESSION_REVOKED', 'การเข้าใช้ผ่าน Microsoft ถูกยกเลิก กรุณาเข้าสู่ระบบใหม่');
    }

    const user: AuthUser = {
      id: userId,
      username: payload.username,
      roleId: BigInt(payload.roleId),
      roleCode: payload.roleCode,
      permissions: payload.permissions,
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
