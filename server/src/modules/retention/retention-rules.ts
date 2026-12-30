export type RetentionCutoffs = {
  gpsPartitionBefore: Date;
  auditPartitionBefore: Date;
  statusHistory: Date;
  workOrders: Date;
  sessions: Date;
  streams: Date;
  evidenceExports: Date;
  gpsExports: Date;
  alerts: Date;
  notifications: Date;
  authCodeRequests: Date;
  refreshTokens: Date;
  inbox: Date;
  callLogs: Date;
};

export const RETENTION_BATCH_SIZE = 5000;
export const RETENTION_MAX_BATCHES = 200;

const DAY_MS = 24 * 60 * 60 * 1000;
const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;
const RUN_OFFSET_MS = (3 * 60 + 30) * 60 * 1000;

function monthsAgo(now: Date, months: number): Date {
  const targetMonthIndex = now.getUTCFullYear() * 12 + now.getUTCMonth() - months;
  const year = Math.floor(targetMonthIndex / 12);
  const month = targetMonthIndex - year * 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const day = Math.min(now.getUTCDate(), lastDay);
  return new Date(
    Date.UTC(
      year,
      month,
      day,
      now.getUTCHours(),
      now.getUTCMinutes(),
      now.getUTCSeconds(),
      now.getUTCMilliseconds(),
    ),
  );
}

function monthStartMonthsAgo(now: Date, months: number): Date {
  const targetMonthIndex = now.getUTCFullYear() * 12 + now.getUTCMonth() - months;
  const year = Math.floor(targetMonthIndex / 12);
  return new Date(Date.UTC(year, targetMonthIndex - year * 12, 1));
}

function daysAgo(now: Date, days: number): Date {
  return new Date(now.getTime() - days * DAY_MS);
}

export function retentionCutoffs(now: Date): RetentionCutoffs {
  return {
    gpsPartitionBefore: monthStartMonthsAgo(now, 3),
    auditPartitionBefore: monthStartMonthsAgo(now, 12),
    statusHistory: monthsAgo(now, 3),
    workOrders: monthsAgo(now, 3),
    sessions: monthsAgo(now, 3),
    streams: monthsAgo(now, 12),
    evidenceExports: monthsAgo(now, 12),
    gpsExports: monthsAgo(now, 12),
    alerts: daysAgo(now, 90),
    notifications: daysAgo(now, 90),
    authCodeRequests: daysAgo(now, 30),
    refreshTokens: daysAgo(now, 30),
    inbox: daysAgo(now, 30),
    callLogs: daysAgo(now, 30),
  };
}

export function partitionsToDrop(
  existing: string[],
  table: 'GpsLocations' | 'AuditLogs',
  before: Date,
): string[] {
  const pattern = new RegExp(`^${table}_([0-9]{4})([0-9]{2})$`);
  const found: { name: string; start: number }[] = [];
  for (const name of existing) {
    const match = pattern.exec(name);
    if (!match) continue;
    const month = Number(match[2]);
    if (month < 1 || month > 12) continue;
    const start = Date.UTC(Number(match[1]), month - 1, 1);
    if (start < before.getTime()) found.push({ name, start });
  }
  return found.sort((a, b) => a.start - b.start).map((p) => p.name);
}

export function splitByUpperBound(
  candidates: string[],
  upperBounds: ReadonlyMap<string, Date | null>,
  before: Date,
): { drop: string[]; skipped: string[] } {
  const drop: string[] = [];
  const skipped: string[] = [];
  for (const name of candidates) {
    const upper = upperBounds.get(name);
    if (upper && upper.getTime() <= before.getTime()) drop.push(name);
    else skipped.push(name);
  }
  return { drop, skipped };
}

export function nextRunAt(now: Date): Date {
  const local = new Date(now.getTime() + BANGKOK_OFFSET_MS);
  const localMidnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  let candidate = localMidnight + RUN_OFFSET_MS;
  if (candidate <= local.getTime()) candidate += DAY_MS;
  return new Date(candidate - BANGKOK_OFFSET_MS);
}
