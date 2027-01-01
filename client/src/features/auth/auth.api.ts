import type { AxiosRequestConfig } from 'axios';

import { api } from '@/lib/apiClient';
import { authConfigSchema, authUserSchema, loginResponseSchema } from './auth.contract';

export type { AuthConfig, LoginResp } from './auth.contract';

export type SetupPasswordBody = { username: string; setupCode: string; newPassword: string };

export type ChangePasswordBody = { oldPassword: string; newPassword: string };

const FINISHES_AFTER_LEAVING_THE_PAGE: AxiosRequestConfig = { adapter: 'fetch', fetchOptions: { keepalive: true } };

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
    await api.post<unknown>('/auth/logout', null, {
      ...FINISHES_AFTER_LEAVING_THE_PAGE,
      ...(accessToken ? { headers: { Authorization: `Bearer ${accessToken}` } } : {}),
    });
  },
};
