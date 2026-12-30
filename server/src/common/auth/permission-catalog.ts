export const ROLE_CODES = ['SUPER_ADMIN', 'ADMIN', 'OPERATOR', 'VIEWER', 'TEAM_LEADER'] as const;
export type RoleCode = (typeof ROLE_CODES)[number];

const ROLE_SET: ReadonlySet<string> = new Set(ROLE_CODES);

export function isRoleCode(value: unknown): value is RoleCode {
  return typeof value === 'string' && ROLE_SET.has(value);
}

export function isSuperAdmin(roleCode: RoleCode | null): boolean {
  return roleCode === 'SUPER_ADMIN';
}

export const ROLE_NAMES_TH: Record<RoleCode, string> = {
  SUPER_ADMIN: 'ผู้ดูแลระบบสูงสุด',
  ADMIN: 'ผู้ดูแลระบบ',
  OPERATOR: 'ผู้ปฏิบัติการ',
  VIEWER: 'ผู้ดูข้อมูล',
  TEAM_LEADER: 'หัวหน้าทีม',
};

export const PERMISSION_CODES = [
  'dashboard:view',
  'tracking:view',
  'tracking:history',
  'tracking:export',
  'work-orders:read',
  'work-orders:edit-note',
  'booking:read',
  'booking:refresh',
  'devices:read',
  'org:read',
  'org:manage',
  'users:read',
  'users:manage',
  'roles:manage',
  'streaming:view-live',
  'streaming:live-wall',
  'streaming:talk',
  'playback:view',
  'evidence:export',
  'evidence:download',
  'notifications:read',
  'alerts:view',
  'alerts:manage',
  'audit:view',
  'settings:manage',
] as const;
export type PermissionCode = (typeof PERMISSION_CODES)[number];

const CODE_SET: ReadonlySet<string> = new Set(PERMISSION_CODES);

export function isPermissionCode(value: unknown): value is PermissionCode {
  return typeof value === 'string' && CODE_SET.has(value);
}

export const RESERVED_SUPER_ADMIN_PERMISSIONS: readonly PermissionCode[] = [
  'audit:view',
  'settings:manage',
  'roles:manage',
];

const OPERATOR_PERMISSIONS: readonly PermissionCode[] = [
  'dashboard:view',
  'tracking:view',
  'tracking:history',
  'tracking:export',
  'work-orders:read',
  'work-orders:edit-note',
  'booking:read',
  'booking:refresh',
  'devices:read',
  'org:read',
  'streaming:view-live',
  'streaming:live-wall',
  'streaming:talk',
  'playback:view',
  'evidence:export',
  'evidence:download',
  'notifications:read',
  'alerts:view',
  'alerts:manage',
];

export const ROLE_PERMISSIONS: Record<RoleCode, readonly PermissionCode[]> = {
  SUPER_ADMIN: PERMISSION_CODES,
  ADMIN: PERMISSION_CODES.filter(
    (p) => OPERATOR_PERMISSIONS.includes(p) || p === 'org:manage' || p === 'users:read' || p === 'users:manage',
  ),
  OPERATOR: OPERATOR_PERMISSIONS,
  TEAM_LEADER: PERMISSION_CODES.filter(
    (p) =>
      p === 'tracking:view' ||
      p === 'work-orders:read' ||
      p === 'booking:read' ||
      p === 'devices:read' ||
      p === 'streaming:view-live' ||
      p === 'notifications:read',
  ),
  VIEWER: [
    'dashboard:view',
    'tracking:view',
    'tracking:history',
    'work-orders:read',
    'booking:read',
    'devices:read',
    'org:read',
    'notifications:read',
    'alerts:view',
  ],
};

export const ROLE_SCOPE: Record<RoleCode, 'all' | 'team'> = {
  SUPER_ADMIN: 'all',
  ADMIN: 'all',
  OPERATOR: 'all',
  VIEWER: 'all',
  TEAM_LEADER: 'team',
};

export function isTeamScoped(roleCode: RoleCode): boolean {
  return ROLE_SCOPE[roleCode] !== 'all';
}

export function effectivePermissions(roleCode: RoleCode, granted: readonly string[]): PermissionCode[] {
  if (isSuperAdmin(roleCode)) return [...PERMISSION_CODES];
  return PERMISSION_CODES.filter((code) => granted.includes(code) && !RESERVED_SUPER_ADMIN_PERMISSIONS.includes(code));
}

export type PermissionHolder = { roleCode: RoleCode; permissions: readonly PermissionCode[] };

export function holdsPermission(holder: PermissionHolder, code: PermissionCode): boolean {
  return isSuperAdmin(holder.roleCode) || holder.permissions.includes(code);
}
