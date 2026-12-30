import { CanActivate, ExecutionContext, Injectable, Optional } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AuditWriterService } from '../audit/audit-writer.service';
import { AppException } from '../errors/app-exception';
import type { AuthUser } from './auth-user';
import { LOGIN_ONLY_KEY } from './login-only.decorator';
import { holdsPermission, isTeamScoped, type PermissionCode } from './permission-catalog';
import { IS_PUBLIC_KEY } from './public.decorator';
import { PERMISSIONS_KEY } from './require-permission.decorator';
import { TEAM_SCOPED_KEY, type TeamSession } from './team-scoped.decorator';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Optional() private readonly audit?: AuditWriterService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) return true;

    const req = context.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const user = req.user;
    if (!user) throw new AppException(401, 'UNAUTHORIZED', 'ยังไม่ได้เข้าสู่ระบบ');

    if (isTeamScoped(user.roleCode)) {
      const session = this.reflector.getAllAndOverride<TeamSession | undefined>(TEAM_SCOPED_KEY, targets);
      if (!session) return this.deny(user, req, { deniedReason: 'team-scope' });
      if (session === 'phone' && !user.userDeviceId) return this.deny(user, req, { deniedReason: 'phone-required' });
    }

    if (this.reflector.getAllAndOverride<boolean>(LOGIN_ONLY_KEY, targets)) return true;

    const required = this.reflector.getAllAndOverride<PermissionCode[] | undefined>(PERMISSIONS_KEY, targets);
    if (!required?.length) return this.deny(user, req, { deniedPermissions: 'no-permission-decorator' });

    const missing = required.filter((p) => !holdsPermission(user, p));
    if (missing.length) return this.deny(user, req, { deniedPermissions: missing });
    return true;
  }

  private async deny(user: AuthUser, req: Request, changes: Record<string, unknown>): Promise<never> {
    await this.audit?.insert({
      action: 'ACCESS_DENIED',
      result: 2,
      userId: user.id,
      actorUsername: user.username,
      actorRole: user.roleCode,
      changes,
      httpMethod: req.method,
      requestPath: req.originalUrl ?? req.url,
    });
    throw new AppException(403, 'FORBIDDEN', 'ไม่มีสิทธิ์ใช้งานส่วนนี้');
  }
}
