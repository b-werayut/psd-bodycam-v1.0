export function fixMaxAgeSeconds(unknownAfterSeconds: number, pollIntervalSeconds: number): number {
  return Math.max(1, unknownAfterSeconds) + 2 * Math.max(0, pollIntervalSeconds);
}

export function isFreshFix(at: Date, now: Date, maxAgeSeconds: number): boolean {
  return (now.getTime() - at.getTime()) / 1000 <= maxAgeSeconds;
}
