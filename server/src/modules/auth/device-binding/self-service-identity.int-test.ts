import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppException } from '../../../common/errors/app-exception';
import { bootHttpContext, createTestUsers, dropTestUsers, type HttpContext } from '../../../test/int-helpers';
import { SelfServiceIdentityService, type SelfServiceSecret, type SelfServiceUser } from './self-service-identity.service';

const USER_PREFIX = 't4s_';
const leader = `${USER_PREFIX}lead`;
const operator = `${USER_PREFIX}op`;
const suspended = `${USER_PREFIX}susp`;
const PHONE = '0812345678';

let ctx: HttpContext;
let service: SelfServiceIdentityService;
let leaderId: bigint;

const pass = () => Promise.resolve(true);
const fail = () => Promise.resolve(false);

const codeOf = async (input: { employeeCode: string; phone: string }, secret: SelfServiceSecret = pass): Promise<string> => {
  try {
    await service.verify(input, secret);
    return 'OK';
  } catch (err) {
    if (err instanceof AppException) return `${err.getStatus()} ${(err.getResponse() as { code: string }).code}`;
    throw err;
  }
};

const counters = async () => {
  const [row] = await ctx.sql`select "SelfServiceFailedCount", "SelfServiceLockedAt" from "Users" where "Id" = ${leaderId}`;
  return row;
};

beforeAll(async () => {
  ctx = await bootHttpContext();
  service = ctx.app.get(SelfServiceIdentityService);
  const ids = await createTestUsers(
    ctx.sql,
    [
      { username: leader, role: 'TEAM_LEADER' },
      { username: operator, role: 'OPERATOR' },
      { username: suspended, role: 'TEAM_LEADER', status: 2 },
    ],
    'x',
  );
  leaderId = ids.get(leader)!;
  await ctx.sql`update "Users" set "EmployeeCode" = 'T4S-LEAD', "Phone" = ${PHONE} where "Id" = ${leaderId}`;
  await ctx.sql`update "Users" set "EmployeeCode" = 'T4S-OP', "Phone" = ${PHONE} where "Id" = ${ids.get(operator)!}`;
  await ctx.sql`update "Users" set "EmployeeCode" = 'T4S-SUSP', "Phone" = ${PHONE} where "Id" = ${ids.get(suspended)!}`;
});

beforeEach(async () => {
  await ctx.sql`update "Users" set "SelfServiceFailedCount" = 0, "SelfServiceLockedAt" = null where "Id" = ${leaderId}`;
});

afterAll(async () => {
  await dropTestUsers(ctx.sql, [`${USER_PREFIX}%`]);
  await ctx.close();
});

describe('SelfServiceIdentityService', () => {
  it('unknown code, wrong phone, wrong secret, non-leader and suspended all answer SELF_SERVICE_INVALID', async () => {
    expect(await codeOf({ employeeCode: 'NOPE', phone: PHONE })).toBe('400 SELF_SERVICE_INVALID');
    expect(await codeOf({ employeeCode: 'T4S-LEAD', phone: '0899999999' })).toBe('400 SELF_SERVICE_INVALID');
    expect(await codeOf({ employeeCode: 'T4S-LEAD', phone: PHONE }, fail)).toBe('400 SELF_SERVICE_INVALID');
    expect(await codeOf({ employeeCode: 'T4S-OP', phone: PHONE })).toBe('400 SELF_SERVICE_INVALID');
    expect(await codeOf({ employeeCode: 'T4S-SUSP', phone: PHONE })).toBe('400 SELF_SERVICE_INVALID');
  });

  it('runs the secret on every path so the answer time does not reveal a known code', async () => {
    const unknown = vi.fn(fail);
    await codeOf({ employeeCode: 'NOPE', phone: PHONE }, unknown);
    expect(unknown).toHaveBeenCalledTimes(1);

    const nonLeader = vi.fn(fail);
    await codeOf({ employeeCode: 'T4S-OP', phone: PHONE }, nonLeader);
    expect(nonLeader).toHaveBeenCalledTimes(1);

    await ctx.sql`update "Users" set "SelfServiceLockedAt" = now() where "Id" = ${leaderId}`;
    const locked = vi.fn(pass);
    expect(await codeOf({ employeeCode: 'T4S-LEAD', phone: PHONE }, locked)).toBe('423 SELF_SERVICE_LOCKED');
    expect(locked).toHaveBeenCalledTimes(1);
  });

  it('gives the secret a PIN hash to check even when the account has none', async () => {
    await ctx.sql`update "Users" set "PinHash" = null where "Id" = ${leaderId}`;
    const seen: (string | null)[] = [];
    const record = (user: SelfServiceUser) => {
      seen.push(user.pinHash);
      return Promise.resolve(false);
    };
    await codeOf({ employeeCode: 'T4S-LEAD', phone: PHONE }, record);
    await codeOf({ employeeCode: 'NOPE', phone: PHONE }, record);
    expect(seen).toHaveLength(2);
    expect(seen.every((hash) => typeof hash === 'string' && hash.startsWith('$argon2'))).toBe(true);
  });

  it('matches the employee code without case and the phone in any format', async () => {
    let seen: SelfServiceUser | null = null;
    await service.verify({ employeeCode: ' t4s-lead ', phone: '+66 81-234-5678' }, (user) => {
      seen = user;
      return Promise.resolve(true);
    });
    expect(seen).toMatchObject({ id: leaderId, username: leader, phone: PHONE });
  });

  it('counts only failures of a known employee code', async () => {
    await codeOf({ employeeCode: 'NOPE', phone: PHONE });
    await codeOf({ employeeCode: 'T4S-LEAD', phone: '0899999999' });
    await codeOf({ employeeCode: 'T4S-LEAD', phone: PHONE }, fail);
    expect((await counters()).SelfServiceFailedCount).toBe(2);
  });

  it('fifth failure locks and the next call with the right phone answers 423', async () => {
    for (let i = 0; i < 4; i++) expect(await codeOf({ employeeCode: 'T4S-LEAD', phone: '0899999999' })).toBe('400 SELF_SERVICE_INVALID');
    expect(await codeOf({ employeeCode: 'T4S-LEAD', phone: '0899999999' })).toBe('400 SELF_SERVICE_INVALID');
    expect((await counters()).SelfServiceLockedAt).not.toBeNull();

    expect(await codeOf({ employeeCode: 'T4S-LEAD', phone: PHONE })).toBe('423 SELF_SERVICE_LOCKED');
    expect(await codeOf({ employeeCode: 'T4S-LEAD', phone: '0899999999' })).toBe('400 SELF_SERVICE_INVALID');
    await vi.waitFor(async () => {
      const [audit] = await ctx.sql`select count(*)::int as n from "AuditLogs" where "Action" = 'SELF_SERVICE_LOCKED' and "UserId" = ${leaderId}`;
      expect(audit.n).toBeGreaterThanOrEqual(1);
    });
  });

  it('a fifth failure with the right phone locks and answers 423 at once', async () => {
    for (let i = 0; i < 4; i++) expect(await codeOf({ employeeCode: 'T4S-LEAD', phone: PHONE }, fail)).toBe('400 SELF_SERVICE_INVALID');
    expect(await codeOf({ employeeCode: 'T4S-LEAD', phone: PHONE }, fail)).toBe('423 SELF_SERVICE_LOCKED');
    expect((await counters()).SelfServiceLockedAt).not.toBeNull();
  });

  it('a blank employee code answers SELF_SERVICE_INVALID without counting', async () => {
    const secret = vi.fn(fail);
    expect(await codeOf({ employeeCode: '   ', phone: PHONE }, secret)).toBe('400 SELF_SERVICE_INVALID');
    expect(secret).toHaveBeenCalledTimes(1);
    expect((await counters()).SelfServiceFailedCount).toBe(0);
  });

  it('a lock answers 423 even when the secret is right', async () => {
    await ctx.sql`update "Users" set "SelfServiceLockedAt" = now() where "Id" = ${leaderId}`;
    expect(await codeOf({ employeeCode: 'T4S-LEAD', phone: PHONE }, pass)).toBe('423 SELF_SERVICE_LOCKED');
  });

  it('success resets the failure counter', async () => {
    await ctx.sql`update "Users" set "SelfServiceFailedCount" = 3 where "Id" = ${leaderId}`;
    expect(await codeOf({ employeeCode: 'T4S-LEAD', phone: PHONE })).toBe('OK');
    expect((await counters()).SelfServiceFailedCount).toBe(0);
  });
});
