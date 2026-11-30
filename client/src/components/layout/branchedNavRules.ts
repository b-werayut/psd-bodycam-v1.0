import { NAV_GROUPS, type NavGroupId } from '@/app/nav';

export const TREE_PAD = 6;
export const TRUNK_X = 14;
export const BRANCH_INDENT = 40;
const BRANCH_GAP = 10;
const BRANCH_RADIUS = 10;

export type BranchGeometry = {
  height: number;
  trunk: string;
  branches: string[];
  reaches: string[];
  lengths: number[];
};

export function branchGeometry(count: number, rowHeight: number): BranchGeometry {
  const r = Math.max(0, Math.min(BRANCH_RADIUS, rowHeight / 2 - 2));
  const endX = BRANCH_INDENT - BRANCH_GAP;
  const rowY = (k: number) => TREE_PAD + k * rowHeight + rowHeight / 2;
  const curve = (k: number) => `A ${r} ${r} 0 0 0 ${TRUNK_X + r} ${rowY(k)} H ${endX}`;
  const rows = Array.from({ length: count }, (_, k) => k);

  return {
    height: TREE_PAD * 2 + count * rowHeight,
    trunk: count > 0 ? `M ${TRUNK_X} 0 V ${rowY(count - 1) - r}` : '',
    branches: rows.map((k) => `M ${TRUNK_X} ${rowY(k) - r} ${curve(k)}`),
    reaches: rows.map((k) => `M ${TRUNK_X} 0 V ${rowY(k) - r} ${curve(k)}`),
    lengths: rows.map((k) => rowY(k) - r + (Math.PI * r) / 2 + (endX - TRUNK_X - r)),
  };
}

export const FOLDED_GROUPS_STORAGE_KEY = 'bodycam.nav.folded';

const KNOWN_GROUPS = new Set<string>(NAV_GROUPS.map((group) => group.id));

export function readFoldedGroups(): Set<NavGroupId> {
  try {
    const raw = window.localStorage.getItem(FOLDED_GROUPS_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed.filter((id): id is NavGroupId => typeof id === 'string' && KNOWN_GROUPS.has(id)),
    );
  } catch {
    return new Set();
  }
}

export function writeFoldedGroups(folded: ReadonlySet<NavGroupId>): void {
  try {
    window.localStorage.setItem(FOLDED_GROUPS_STORAGE_KEY, JSON.stringify([...folded]));
  } catch {
    return undefined;
  }
}

export function toggleFolded(
  folded: ReadonlySet<NavGroupId>,
  id: NavGroupId,
): Set<NavGroupId> {
  const next = new Set(folded);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}
