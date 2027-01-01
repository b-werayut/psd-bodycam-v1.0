import type { AuthUser } from '@/stores/authStore';

export type RouteAccess = {
  anyOf: readonly string[];
  allOf?: readonly string[] | undefined;
};

export const ROUTE_ACCESS = {
  '': { anyOf: ['dashboard:view'] },
  tracking: { anyOf: ['tracking:view'] },
  'tracking/history': { anyOf: ['tracking:history'] },
  'live-wall': { anyOf: ['streaming:live-wall'], allOf: ['streaming:view-live'] },
  'work-orders': { anyOf: ['work-orders:read'] },
  'work-orders/:id': { anyOf: ['work-orders:read'] },
  evidence: { anyOf: ['playback:view'], allOf: ['devices:read'] },
  users: { anyOf: ['users:read'] },
  'entra-users': { anyOf: ['users:manage'] },
  devices: { anyOf: ['devices:read'] },
  'camera-guide': { anyOf: ['devices:read'] },
  notifications: { anyOf: ['alerts:view'] },
  'audit-logs': { anyOf: ['audit:view'] },
  settings: { anyOf: ['settings:manage'] },
} as const satisfies Record<string, RouteAccess>;

function segmentsOf(path: string): string[] {
  return path.split('/').filter(Boolean);
}

export function accessForPath(pathname: string): RouteAccess | undefined {
  const target = segmentsOf(pathname);
  if (target.length === 0) return undefined;

  let best: { score: number; access: RouteAccess } | undefined;
  for (const [pattern, access] of Object.entries<RouteAccess>(ROUTE_ACCESS)) {
    const segments = segmentsOf(pattern);
    if (segments.length !== target.length) continue;

    let score = 0;
    let matched = true;
    for (const [index, segment] of segments.entries()) {
      if (segment.startsWith(':')) continue;
      if (segment !== target[index]) {
        matched = false;
        break;
      }
      score += 1;
    }

    if (matched && (!best || score > best.score)) best = { score, access };
  }
  return best?.access;
}

export function canEnter(
  access: RouteAccess,
  permissions: readonly string[] | undefined,
  roleCode?: AuthUser['roleCode'],
): boolean {
  if (roleCode === 'SUPER_ADMIN') return true;
  if (!permissions) return false;
  if (access.allOf?.some((p) => !permissions.includes(p))) return false;
  return access.anyOf.some((p) => permissions.includes(p));
}
