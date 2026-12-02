export type ScopeCameraInput = { myOpen: bigint[]; myPlanned: bigint[]; othersOpen: bigint[] };

export function scopedCameraIds({ myOpen, myPlanned, othersOpen }: ScopeCameraInput): bigint[] {
  const taken = new Set(othersOpen);
  const ids = new Set([...myOpen, ...myPlanned.filter((id) => !taken.has(id))]);
  return [...ids].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}
