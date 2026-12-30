import { useQuery } from '@tanstack/react-query';
import type { TranslationKey } from '@/i18n/locales/th';
import { useLanguage } from '@/i18n/useLanguage';
import { useAuthStore } from '@/stores/authStore';
import { rolesApi } from './users.api';

const ROLE_LABEL_KEYS: Partial<Record<string, TranslationKey>> = {
  SUPER_ADMIN: 'users.role.superAdmin',
  ADMIN: 'users.role.admin',
  OPERATOR: 'users.role.operator',
  VIEWER: 'users.role.viewer',
  TEAM_LEADER: 'users.role.teamLeader',
};

export function useAssignableRoles() {
  const { language, t } = useLanguage();
  const actor = useAuthStore((state) => state.user);
  const query = useQuery({
    queryKey: ['roles', 'assignable', actor?.id, actor?.roleCode],
    queryFn: rolesApi.list,
  });
  return {
    roles: (query.data?.roles ?? [])
      .filter((role) => role.code !== 'SUPER_ADMIN' || actor?.roleCode === 'SUPER_ADMIN')
      .map((role) => {
        const labelKey = ROLE_LABEL_KEYS[role.code];
        return language === 'en' && labelKey ? { ...role, name: t(labelKey) } : role;
      }),
    isPending: query.isPending,
    loadFailed: query.isLoadingError,
    retry: () => void query.refetch(),
  };
}
