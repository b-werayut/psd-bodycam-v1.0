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
