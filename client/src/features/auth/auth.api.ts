import { api } from '@/lib/apiClient';
import { authConfigSchema, authUserSchema, loginResponseSchema } from './auth.contract';

export type { AuthConfig, LoginResp } from './auth.contract';

export const authApi = {
  config: () => api.get<unknown>('/auth/config').then(({ data }) => authConfigSchema.parse(data)),
  login: (username: string, password: string) =>
    api.post<unknown>('/auth/login', { username, password }).then(({ data }) => loginResponseSchema.parse(data)),
  loginWithAzure: (idToken: string) =>
    api.post<unknown>('/auth/azure', { idToken }).then(({ data }) => loginResponseSchema.parse(data)),
  me: () => api.get<unknown>('/auth/me').then(({ data }) => authUserSchema.parse(data)),
  logout: async (accessToken?: string | null): Promise<void> => {
    await api.post<unknown>('/auth/logout', null, accessToken ? {
      headers: { Authorization: `Bearer ${accessToken}` },
    } : {});
  },
};
