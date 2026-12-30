import { create } from 'zustand';
import type { AuthUser } from '@/features/auth/auth.contract';
import type { TranslationKey } from '@/i18n/locales/th';

export type { AuthUser, RoleCode } from '@/features/auth/auth.contract';

export type AuthNotice = { key: TranslationKey; params?: Record<string, string>; username?: string };

type AuthState = {
  accessToken: string | null;
  user: AuthUser | null;
  epoch: number;
  notice: AuthNotice | null;
  signedOut: boolean;
  setAuth: (accessToken: string, user: AuthUser) => void;
  clear: (notice?: AuthNotice) => void;
  setNotice: (notice: AuthNotice) => void;
  consumeNotice: () => AuthNotice | null;
};

export const useAuthStore = create<AuthState>((set, get) => ({
  accessToken: null,
  user: null,
  epoch: 0,
  notice: null,
  signedOut: false,
  setAuth: (accessToken, user) =>
    set((state) => ({ accessToken, user, signedOut: false, epoch: state.epoch + 1 })),
  clear: (notice) =>
    set((state) => ({
      accessToken: null,
      user: null,
      notice: notice ?? null,
      signedOut: !notice,
      epoch: state.epoch + 1,
    })),
  setNotice: (notice) => set({ notice }),
  consumeNotice: () => {
    const notice = get().notice;
    if (notice) set({ notice: null });
    return notice;
  },
}));
