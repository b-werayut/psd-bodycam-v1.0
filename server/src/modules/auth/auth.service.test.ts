import { expect, it, vi } from 'vitest';
import { AuthService } from './auth.service';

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
