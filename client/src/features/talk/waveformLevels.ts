export const WAVE_FLOOR = 0.1;

export const WAVE_PUSH_EVERY_FRAMES = 4;

export const WAVE_HISTORY_MAX = 80;

const ATTACK_MS = 40;
const RELEASE_MS = 240;
const MAX_STEP_MS = 50;
const GAIN = 1.15;

export function waveLevel(peak: number): number {
  if (!Number.isFinite(peak) || peak <= 0) return 0;
  return Math.min(1, Math.sqrt(peak) * GAIN);
}

export function stepEnvelope(current: number, target: number, dtMs: number): number {
  const tau = target > current ? ATTACK_MS : RELEASE_MS;
  const dt = Math.max(0, Math.min(dtMs, MAX_STEP_MS));
  return current + (target - current) * (1 - Math.exp(-dt / tau));
}

export function barScale(level: number): number {
  const v = Math.max(0, Math.min(1, level));
  return WAVE_FLOOR + (1 - WAVE_FLOOR) * v;
}

export function pushHistory(history: readonly number[], level: number): number[] {
  const next = history.length >= WAVE_HISTORY_MAX ? history.slice(1) : history.slice();
  next.push(level);
  return next;
}
