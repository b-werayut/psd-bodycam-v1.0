export type UsersTab = 'users' | 'requests' | 'roles';

export const USERS_TAB_PARAM = 'tab';

export const USERS_REQUESTS_PATH = `/users?${USERS_TAB_PARAM}=requests`;

export function usersTabOf(raw: string | null, access: { canManage: boolean; canReadRoles: boolean }): UsersTab {
  if (raw === 'requests' && access.canManage) return 'requests';
  if (raw === 'roles' && access.canReadRoles) return 'roles';
  return 'users';
}
