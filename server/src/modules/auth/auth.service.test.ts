import { afterEach, expect, it, vi } from 'vitest';
import { verifyAccessToken } from '../../common/auth/access-token';
import { AuthService } from './auth.service';

afterEach(() => vi.unstubAllEnvs());

it('issues an SSO session with the current account version when linking succeeds', async () => {
  vi.stubEnv('JWT_ACCESS_SECRET', 'unit-test-only-sso-secret-0123456789abcdef');
  const user = {
    Id: 31n, Username: 'operator', FirstName: 'Operator', LastName: '', Email: 'operator@example.test',
    RoleId: 3n, RoleCode: 'OPERATOR', RoleName: 'Operator', HasPassword: true,
    Status: 1, SsoEnabled: true, SsoVersion: 2,
  };
  const db = {
    select: () => ({ from: () => ({ innerJoin: () => ({ where: () => ({ limit: async () => [user] }) }) }) }),
    update: () => ({ set: () => ({ where: () => ({ returning: async () => [{ id: 31n }] }) }) }),
  };
  const issueRefreshToken = vi.fn().mockResolvedValue('sso-refresh-token');
  const roleGrants = vi.fn().mockResolvedValue(['devices:read']);
  const audit = vi.fn();
  const verify = vi.fn().mockResolvedValue({ objectId: 'microsoft-id', email: 'operator@example.test' });
  const args = [db, { issueRefreshToken }, { roleGrants }, {}, audit, { verify }, {}, {}] as unknown as ConstructorParameters<typeof AuthService>;

  const signedIn = await new AuthService(...args).loginWithAzure('verified-id-token');

  expect(signedIn).toMatchObject({ refreshToken: 'sso-refresh-token', device: null, user: { id: '31', roleCode: 'OPERATOR' } });
  expect('accessToken' in signedIn && await verifyAccessToken(signedIn.accessToken)).toMatchObject({
    sub: '31', ssoVersion: 2, permissions: ['devices:read'],
  });
  expect(issueRefreshToken).toHaveBeenCalledWith(31n, db, null, 2);
  expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: 'LOGIN_SSO', userId: 31n, result: 1 }));
});

it('refuses SSO when the account changes after identity lookup and before linking', async () => {
  const user = { Id: 31n, Username: 'operator', RoleCode: 'OPERATOR', Status: 1, SsoEnabled: true, SsoVersion: 1 };
  const db = {
    select: () => ({ from: () => ({ innerJoin: () => ({ where: () => ({ limit: async () => [user] }) }) }) }),
    update: () => ({ set: () => ({ where: () => ({ returning: async () => [] }) }) }),
  };
  const issueRefreshToken = vi.fn();
  const audit = vi.fn();
  const verify = vi.fn().mockResolvedValue({ objectId: 'microsoft-id', email: 'operator@example.test' });
  const args = [db, { issueRefreshToken }, {}, {}, audit, { verify }, {}, {}] as unknown as ConstructorParameters<typeof AuthService>;

  await expect(new AuthService(...args).loginWithAzure('verified-id-token')).rejects.toMatchObject({
    response: { code: 'SSO_DISABLED_FOR_USER' },
  });

  expect(issueRefreshToken).not.toHaveBeenCalled();
  expect(audit).toHaveBeenCalledWith(expect.objectContaining({
    action: 'LOGIN_SSO_DENIED', userId: 31n, changes: { reason: 'sso-disabled' },
  }));
});
