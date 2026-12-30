import 'reflect-metadata';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import type { AuditWriterService } from '../audit/audit-writer.service';
import type { AuthUser } from './auth-user';
import { PermissionsGuard } from './permissions.guard';
import { RequirePermission } from './require-permission.decorator';
import { TeamScoped } from './team-scoped.decorator';

class FixtureController {
  @RequirePermission('work-orders:read')
  list(): void {
    return undefined;
  }

  @TeamScoped()
  @RequirePermission('work-orders:read')
  phoneList(): void {
    return undefined;
  }
}

function fixture(request: object, type = 'http', handler: () => void = FixtureController.prototype.list) {
  const insert = vi.fn<AuditWriterService['insert']>().mockResolvedValue(undefined);
  const guard = new PermissionsGuard(new Reflector(), { insert } as unknown as AuditWriterService);
  const context = {
    getType: () => type,
    getHandler: () => handler,
    getClass: () => FixtureController,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  return { guard, context, insert };
}

const teamLeader: AuthUser = {
  id: 7n,
  username: 'teamleader1',
  roleId: 5n,
  roleCode: 'TEAM_LEADER',
  permissions: ['work-orders:read'],
};

describe('PermissionsGuard', () => {
  it('lets non-HTTP transports through without reading the request', async () => {
    const getRequest = vi.fn();
    const { guard, context } = fixture({}, 'ws');
    Object.assign(context, { switchToHttp: () => ({ getRequest }) });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(getRequest).not.toHaveBeenCalled();
  });

  it('answers 401 when no authenticated user reached a protected route', async () => {
    const { guard, context, insert } = fixture({ method: 'GET', url: '/api/work-orders' });

    await expect(guard.canActivate(context)).rejects.toMatchObject({ status: 401, code: 'UNAUTHORIZED' });
    expect(insert).not.toHaveBeenCalled();
  });

  it('denies a role outside the catalog on a route that is not team scoped, whatever it was granted', async () => {
    const stranger = { ...teamLeader, roleCode: 'DISPATCHER' };
    const { guard, context, insert } = fixture({ method: 'GET', url: '/work-orders', user: stranger });

    await expect(guard.canActivate(context)).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ changes: { deniedReason: 'team-scope' } }));
  });

  it('lets a team leader into a team route only from a bound phone', async () => {
    const { phoneList } = FixtureController.prototype;
    const phone = fixture({ method: 'GET', url: '/mobile/jobs', user: { ...teamLeader, userDeviceId: 9n } }, 'http', phoneList);
    const web = fixture({ method: 'GET', url: '/mobile/jobs', user: { ...teamLeader, userDeviceId: null } }, 'http', phoneList);

    await expect(phone.guard.canActivate(phone.context)).resolves.toBe(true);
    await expect(web.guard.canActivate(web.context)).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    expect(web.insert).toHaveBeenCalledWith(expect.objectContaining({ changes: { deniedReason: 'phone-required' } }));
  });

  it('audits a denial with the request url when the original url is not set', async () => {
    const { guard, context, insert } = fixture({ method: 'GET', url: '/work-orders', user: teamLeader });

    await expect(guard.canActivate(context)).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({
      action: 'ACCESS_DENIED',
      userId: 7n,
      changes: { deniedReason: 'team-scope' },
      httpMethod: 'GET',
      requestPath: '/work-orders',
    }));
  });
});
