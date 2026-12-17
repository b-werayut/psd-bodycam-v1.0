import { Logger } from '@nestjs/common';
import { afterEach, expect, it, vi } from 'vitest';
import type { AuthUser } from '../../common/auth/auth-user';
import type { DrizzleDB } from '../../db/db.types';
import type { RealtimeGateway } from '../realtime/realtime.gateway';
import { EntraUserSyncService } from './entra-user-sync.service';
import * as graph from './graph-users.client';

const superAdmin = { id: 1n, roleCode: 'SUPER_ADMIN' } as AuthUser;
const realtime = { bus: null } as RealtimeGateway;

const graphConfig: graph.GraphConfig = {
  tenantId: '11111111-2222-3333-4444-555555555555',
  clientId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
  clientSecret: 'secret',
  allowedDomains: [],
  domainField: 'userPrincipalName',
  includeAll: false,
};

const query = (outcome: () => Promise<unknown>): unknown => {
  const chain: unknown = new Proxy(
    {},
    {
      get: (_target, key) =>
        key === 'then'
          ? (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => outcome().then(resolve, reject)
          : () => chain,
    },
  );
  return chain;
};

afterEach(() => vi.restoreAllMocks());

it('propagates an unexpected configuration error without fetching the directory or using the database', async () => {
  const select = vi.fn();
  const db = { select } as unknown as DrizzleDB;
  const service = new EntraUserSyncService(db, realtime);
  const error = new Error('configuration reader failed');
  const config = vi.spyOn(graph, 'readGraphConfig').mockImplementationOnce(() => { throw error; });
  const fetchUsers = vi.spyOn(graph, 'fetchEntraUsers');

  try {
    await expect(service.sync({ id: 1n, roleCode: 'SUPER_ADMIN' } as AuthUser, {})).rejects.toBe(error);
    expect(select).not.toHaveBeenCalled();
    expect(fetchUsers).not.toHaveBeenCalled();
  } finally {
    config.mockRestore();
    fetchUsers.mockRestore();
  }
});

it('reports a Microsoft Graph failure that is not an Error as GRAPH_UNAVAILABLE', async () => {
  vi.spyOn(graph, 'readGraphConfig').mockReturnValueOnce(graphConfig);
  vi.spyOn(graph, 'fetchEntraUsers').mockRejectedValueOnce('socket hang up');
  const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  const select = vi.fn();

  await expect(new EntraUserSyncService({ select } as unknown as DrizzleDB, realtime).sync(superAdmin, {})).rejects.toMatchObject({
    code: 'GRAPH_UNAVAILABLE',
    message: expect.stringContaining('socket hang up'),
  });
  expect(logged).toHaveBeenCalledWith('Failed to fetch users from Microsoft Graph: socket hang up');
  expect(select).not.toHaveBeenCalled();
});

it.each([
  [
    new graph.GraphRequestError('token', 401, 'invalid client'),
    'ขอ token จาก Microsoft ไม่สำเร็จ (401): invalid client',
    'Failed to fetch users from Microsoft Graph: Microsoft token request failed (401): invalid client',
  ],
  [
    new graph.GraphRequestError('users', 503, ''),
    'ติดต่อ Microsoft Graph ไม่สำเร็จ (503)',
    'Failed to fetch users from Microsoft Graph: Graph users request failed (503)',
  ],
])('answers a Graph request failure in Thai and logs it in English (%s)', async (failure, response, log) => {
  vi.spyOn(graph, 'readGraphConfig').mockReturnValueOnce(graphConfig);
  vi.spyOn(graph, 'fetchEntraUsers').mockRejectedValueOnce(failure);
  const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

  await expect(new EntraUserSyncService({ select: vi.fn() } as unknown as DrizzleDB, realtime).sync(superAdmin, {})).rejects.toMatchObject({
    code: 'GRAPH_UNAVAILABLE',
    message: response,
  });
  expect(logged).toHaveBeenCalledWith(log);
});

it('stops applying and rethrows a database error that is not a unique violation', async () => {
  vi.spyOn(graph, 'readGraphConfig').mockReturnValueOnce(graphConfig);
  vi.spyOn(graph, 'fetchEntraUsers').mockResolvedValueOnce({
    users: [{
      id: '99999999-8888-7777-6666-555555555555',
      userPrincipalName: 'somchai@psd.co.th',
      displayName: 'สมชาย ใจดี',
      mail: null,
      mobilePhone: null,
      accountEnabled: true,
      userType: 'Member',
    }],
    fetched: 1,
    droppedByDomain: 0,
    filteredAtGraph: true,
    domainFilteredAtGraph: false,
    domainField: 'userPrincipalName',
  });
  const failure = new Error('connection terminated');
  const local = {
    Id: 2n, Username: 'somchai', Email: 'somchai@psd.co.th', Phone: null,
    FirstName: null, LastName: null, AzureObjectId: null, RoleCode: 'OPERATOR',
  };
  const db = {
    select: () => query(async () => [local]),
    update: () => query(() => Promise.reject(failure)),
  } as unknown as DrizzleDB;

  await expect(new EntraUserSyncService(db, realtime).sync(superAdmin, { dryRun: false })).rejects.toBe(failure);
});
