import { itemAt } from '../../common/validation/present';
import type { DeviceId } from '../../db/ids';
export type UsageSession = {
  deviceId: DeviceId;
  startedAt: Date;
  endedAt: Date | null;
};

export type UsageDay = { date: string; usageSeconds: number; camerasUsed: number; sessions: number };
export type DeviceUsage = { deviceId: DeviceId; usageSeconds: number; sessions: number };

const BANGKOK_OFFSET_MS = 7 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;

export function bangkokDayStart(at: Date): Date {
  const local = at.getTime() + BANGKOK_OFFSET_MS;
  return new Date(Math.floor(local / DAY_MS) * DAY_MS - BANGKOK_OFFSET_MS);
}

function bangkokDate(dayStart: Date): string {
  return new Date(dayStart.getTime() + BANGKOK_OFFSET_MS).toISOString().slice(0, 10);
}

export function lastBangkokDays(now: Date, count: number): { date: string; from: Date; to: Date }[] {
  const todayStart = bangkokDayStart(now).getTime();
  const days: { date: string; from: Date; to: Date }[] = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const from = new Date(todayStart - i * DAY_MS);
    days.push({ date: bangkokDate(from), from, to: new Date(from.getTime() + DAY_MS) });
  }
  return days;
}

export function usageByDay(
  sessions: UsageSession[],
  now: Date,
  dayCount: number,
): { days: UsageDay[]; perDevice: DeviceUsage[]; totalSessions: number } {
  const windows = lastBangkokDays(now, dayCount);
  const nowMs = now.getTime();

  const days = windows.map((w) => {
    const fromMs = w.from.getTime();
    const toMs = Math.min(w.to.getTime(), nowMs);
    const perDay = new Map<DeviceId, number>();
    let totalMs = 0;
    let count = 0;

    for (const s of sessions) {
      const start = Math.max(s.startedAt.getTime(), fromMs);
      const end = Math.min(s.endedAt ? s.endedAt.getTime() : nowMs, toMs);
      const overlap = end - start;
      if (overlap <= 0) continue;
      totalMs += overlap;
      count += 1;
      perDay.set(s.deviceId, (perDay.get(s.deviceId) ?? 0) + overlap);
    }

    return {
      date: w.date,
      usageSeconds: Math.round(totalMs / 1000),
      camerasUsed: [...perDay.values()].filter((ms) => Math.round(ms / 1000) > 0).length,
      sessions: count,
    };
  });

  const windowStartMs = itemAt(windows, 0).from.getTime();
  const windowEndMs = Math.min(itemAt(windows, windows.length - 1).to.getTime(), nowMs);
  const perDeviceMap = new Map<DeviceId, { ms: number; sessions: number }>();
  // Each session overlaps the whole window once, even when it spans several days.
  let totalSessions = 0;
  for (const s of sessions) {
    const start = Math.max(s.startedAt.getTime(), windowStartMs);
    const end = Math.min(s.endedAt ? s.endedAt.getTime() : nowMs, windowEndMs);
    const overlap = end - start;
    if (overlap <= 0) continue;
    totalSessions += 1;
    const agg = perDeviceMap.get(s.deviceId) ?? { ms: 0, sessions: 0 };
    agg.ms += overlap;
    agg.sessions += 1;
    perDeviceMap.set(s.deviceId, agg);
  }

  const perDevice: DeviceUsage[] = [...perDeviceMap.entries()]
    .map(([deviceId, agg]) => ({
      deviceId,
      usageSeconds: Math.round(agg.ms / 1000),
      sessions: agg.sessions,
    }))
    .filter((d) => d.usageSeconds > 0)
    .sort((a, b) =>
      b.usageSeconds !== a.usageSeconds ? b.usageSeconds - a.usageSeconds : Number(a.deviceId - b.deviceId),
    );

  return { days, perDevice, totalSessions };
}
