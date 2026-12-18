import 'reflect-metadata';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { beforeEach, expect, it, vi } from 'vitest';
import type { DrizzleDB } from '../../db/db.types';
import { signAccessToken } from './access-token';
import type { AuthUser, JwtPayload } from './auth-user';
import { deviceSessionActive } from './device-session';
import { JwtAuthGuard } from './jwt-auth.guard';

vi.mock('./device-session', () => ({ deviceSessionActive: vi.fn() }));

const db = {} as DrizzleDB;
const leader: JwtPayload = { sub: '5', username: 'lead5', roleId: '4', roleCode: 'TEAM_LEADER', permissions: [], ssoVersion: null };

const httpContext = (request: object) =>
  ({
    getType: () => 'http',
    getHandler: () => () => undefined,
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => request }),
  }) as unknown as ExecutionContext;

const requestWith = async (payload: JwtPayload): Promise<{ headers: { authorization: string }; user?: AuthUser }> => ({
  headers: { authorization: `Bearer ${await signAccessToken(payload)}` },
});

beforeEach(() => {
  vi.mocked(deviceSessionActive).mockReset();
});

it('lets non-HTTP transports through without reading a bearer token', async () => {
  const switchToHttp = vi.fn();
  const context = { getType: () => 'ws', switchToHttp } as unknown as ExecutionContext;

  await expect(new JwtAuthGuard(new Reflector(), db).canActivate(context)).resolves.toBe(true);
  expect(switchToHttp).not.toHaveBeenCalled();
});

it('never looks up a device for a token without a device claim', async () => {
  const request = await requestWith(leader);

  await expect(new JwtAuthGuard(new Reflector(), db).canActivate(httpContext(request))).resolves.toBe(true);

  expect(deviceSessionActive).not.toHaveBeenCalled();
  expect(request.user).toMatchObject({ id: 5n, userDeviceId: null });
});

it('admits a device token whose device is still usable and records the device on the user', async () => {
  vi.mocked(deviceSessionActive).mockResolvedValue(true);
  const request = await requestWith({ ...leader, did: '9' });

  await expect(new JwtAuthGuard(new Reflector(), db).canActivate(httpContext(request))).resolves.toBe(true);

  expect(deviceSessionActive).toHaveBeenCalledWith(db, 5n, 9n);
  expect(request.user).toMatchObject({ id: 5n, userDeviceId: 9n });
});

it('refuses a device token whose device is no longer usable with DEVICE_REVOKED', async () => {
  vi.mocked(deviceSessionActive).mockResolvedValue(false);
  const request = await requestWith({ ...leader, did: '9' });

  await expect(new JwtAuthGuard(new Reflector(), db).canActivate(httpContext(request))).rejects.toMatchObject({
    code: 'DEVICE_REVOKED',
  });
  expect(request.user).toBeUndefined();
});
