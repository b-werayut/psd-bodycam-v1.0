import { api } from '@/lib/apiClient';
import { authConfigSchema, authUserSchema, loginResponseSchema } from './auth.contract';

export type { AuthConfig, LoginResp } from './auth.contract';

export type SetupPasswordBody = { username: string; setupCode: string; newPassword: string };

export type ChangePasswordBody = { oldPassword: string; newPassword: string };

export const authApi = {
  config: () => api.get<unknown>('/auth/config').then(({ data }) => authConfigSchema.parse(data)),
  login: (username: string, password: string) =>
    api.post<unknown>('/auth/login', { username, password }).then(({ data }) => loginResponseSchema.parse(data)),
  loginWithAzure: (idToken: string) =>
    api.post<unknown>('/auth/azure', { idToken }).then(({ data }) => loginResponseSchema.parse(data)),
  setupPassword: async (body: SetupPasswordBody): Promise<void> => {
    await api.post<unknown>('/auth/setup-password', body);
  },
  requestSetupCode: async (username: string): Promise<void> => {
    await api.post<unknown>('/auth/setup-code-request', { username });
  },
  changePassword: async (body: ChangePasswordBody): Promise<void> => {
    await api.post<unknown>('/auth/change-password', body);
  },
  me: () => api.get<unknown>('/auth/me').then(({ data }) => authUserSchema.parse(data)),
  logout: async (accessToken?: string | null): Promise<void> => {
    await api.post<unknown>('/auth/logout', null, accessToken ? {
      headers: { Authorization: `Bearer ${accessToken}` },
    } : {});
  },
};
