import 'dotenv/config';
import postgres from 'postgres';
import { SETTING_DEFAULTS, type SettingKey } from '../src/common/settings/setting-spec';
import { displayStateOf } from '../src/modules/device-status/observation';
import { isActiveDevice } from '../src/modules/sessions/session-snapshot';
import {
  formatInstant,
  formatTimeline,
  historyUpperBound,
  verifySessionsInRange,
  type VerifyInput,
} from '../src/modules/sessions/verify-sessions';
import { firstRow, itemAt } from '../src/common/validation/present';
import { errorMessage } from '../src/common/errors/describe-error';

const TIME_ZONE = 'Asia/Bangkok';
const SWEEP_SLACK_SECONDS = 60;
const DAY_MS = 24 * 60 * 60 * 1000;
const SESSION_KEYS: SettingKey[] = [
  'camera.activation-debounce-minutes',
  'session.merge-gap-minutes',
  'session.unknown-max-minutes',
  'session.max-segment-hours',
];

const USAGE = `Usage: npm run sessions:verify -- (--device <code> [--device <code> ...] | --all) [--from <iso>] [--to <iso>]
Default range: the last 24 hours. Times need Z or an offset. Exit codes: 0 ok, 1 violations found, 2 bad arguments, 3 runtime failure.`;

class UsageError extends Error {}

type Args = { devices: string[]; all: boolean; from: Date | null; to: Date | null };

function parseInstant(flag: string, value: string | undefined): Date {
  if (value === undefined || value.startsWith('--')) throw new UsageError(`${flag} needs a value`);
  if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(value)) throw new UsageError(`${flag} must end with Z or a UTC offset: ${value}`);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new UsageError(`${flag} is not a valid ISO date: ${value}`);
  return date;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { devices: [], all: false, from: null, to: null };
  for (let i = 0; i < argv.length; i++) {
    const flag = itemAt(argv, i);
    if (flag === '--all') args.all = true;
    else if (flag === '--device') {
      const value = argv[++i];
      if (value === undefined || value.startsWith('--')) throw new UsageError('--device needs a value');
      args.devices.push(value);
    } else if (flag === '--from') args.from = parseInstant(flag, argv[++i]);
    else if (flag === '--to') args.to = parseInstant(flag, argv[++i]);
    else throw new UsageError(`unexpected argument ${flag}`);
  }
  if (!args.all && args.devices.length === 0) throw new UsageError('give --device <code> or --all');
  if (args.all && args.devices.length > 0) throw new UsageError('use either --all or --device, not both');
  return args;
}

type DeviceRow = { id: string; code: string; status: number; isDeleted: boolean };

async function loadSettings(sql: postgres.Sql, from: Date, to: Date) {
  const rows = await sql<{ key: string; value: string | null; updatedAt: Date }[]>`
    select "SettingKey" as key, "SettingValue" as value, "UpdatedAt" as "updatedAt"
    from "Settings"
    where "SettingKey" in ${sql([...SESSION_KEYS, 'status.unknown-after-seconds'])}`;
  const valueOf = (key: SettingKey): number => {
    const stored = rows.find((row) => row.key === key)?.value;
    const parsed = stored === undefined || stored === null ? Number.NaN : Number(stored);
    return Number.isFinite(parsed) ? parsed : Number(SETTING_DEFAULTS[key]);
  };
  const changed = rows
    .filter((row) => SESSION_KEYS.some((key) => key === row.key))
    .filter((row) => row.updatedAt.getTime() >= from.getTime() && row.updatedAt.getTime() <= to.getTime());
  return {
    session: {
      debounceMinutes: valueOf('camera.activation-debounce-minutes'),
      mergeGapMinutes: valueOf('session.merge-gap-minutes'),
      unknownMaxMinutes: valueOf('session.unknown-max-minutes'),
      maxSegmentHours: valueOf('session.max-segment-hours'),
    },
    unknownAfterSeconds: valueOf('status.unknown-after-seconds'),
    changed,
  };
}

async function warnAboutStoredGap(sql: postgres.Sql, from: Date, to: Date): Promise<void> {
  const rows = await sql<{ code: string; gapFrom: Date; gapUntil: Date }[]>`
    select d."DeviceCode" as code, s."ObservationGapFrom" as "gapFrom", s."ObservationGapUntil" as "gapUntil"
    from "DeviceState" s join "Devices" d on d."Id" = s."DeviceId"
    where s."ObservationGapFrom" is not null and s."ObservationGapUntil" is not null
      and s."ObservationGapUntil" >= ${from} and s."ObservationGapFrom" <= ${to}
    order by d."Id"`;
  for (const row of rows) {
    console.log(
      `WARN device ${row.code} has a stored observation gap ${formatInstant(row.gapFrom, TIME_ZONE)} to ${formatInstant(row.gapUntil, TIME_ZONE)} inside the range; gap-based starts were checked against it, and only the latest gap is kept`,
    );
  }
}

async function loadInput(
  sql: postgres.Sql,
  device: DeviceRow,
  range: { from: Date; to: Date },
  now: Date,
  settings: Awaited<ReturnType<typeof loadSettings>>,
): Promise<VerifyInput> {
  const sessions = await sql<
    { id: string; startedAt: Date; endedAt: Date | null; startInferred: number; endReason: number | null }[]
  >`
    select "Id" as id, "StartedAt" as "startedAt", "EndedAt" as "endedAt", "StartInferred" as "startInferred", "EndReason" as "endReason"
    from "TrackingSessions"
    where "DeviceId" = ${device.id} and "StartedAt" <= ${range.to} and ("EndedAt" is null or "EndedAt" >= ${range.from})
    order by "StartedAt", "Id"`;
  const historyTo = historyUpperBound(range.to, sessions);
  const history = await sql<{ id: string; toState: number; observedAt: Date }[]>`
    (select "Id" as id, "ToState" as "toState", "ObservedAt" as "observedAt" from "DeviceStatusHistory"
      where "DeviceId" = ${device.id} and "ObservedAt" < ${range.from}
      order by "ObservedAt" desc, "Id" desc limit 1)
    union all
    (select "Id", "ToState", "ObservedAt" from "DeviceStatusHistory"
      where "DeviceId" = ${device.id} and "ObservedAt" >= ${range.from} and "ObservedAt" <= ${historyTo})
    order by "observedAt", id`;
  const states = await sql<
    { platformState: number | null; stateSince: Date | null; lastObservedAt: Date | null; gapFrom: Date | null; gapUntil: Date | null }[]
  >`
    select "PlatformState" as "platformState", "StateSince" as "stateSince", "LastObservedAt" as "lastObservedAt",
           "ObservationGapFrom" as "gapFrom", "ObservationGapUntil" as "gapUntil"
    from "DeviceState" where "DeviceId" = ${device.id}`;
  const state = states[0];
  const effective = state ? displayStateOf({ platformState: state.platformState, lastObservedAt: state.lastObservedAt }, now, settings.unknownAfterSeconds) : 'unknown';
  const gap = state?.gapFrom && state.gapUntil ? { from: state.gapFrom, until: state.gapUntil } : null;
  return {
    now,
    rangeFrom: range.from,
    settings: settings.session,
    sweepSlackSeconds: SWEEP_SLACK_SECONDS,
    device: { code: device.code, active: isActiveDevice({ status: device.status, isDeleted: device.isDeleted }) },
    history: history.map((row) => ({ toState: row.toState, observedAt: row.observedAt })),
    sessions: sessions.map((row) => ({ ...row, id: BigInt(row.id) })),
    gap,
    current: { effective, stateSince: state?.stateSince ?? null, lastObservedAt: state?.lastObservedAt ?? null },
  };
}

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set (server/.env)');
  const sql = postgres(url, { max: 1 });
  try {
    const { now } = firstRow(await sql<{ now: Date }[]>`select now() as now`);
    const to = args.to ?? now;
    const from = args.from ?? new Date(to.getTime() - DAY_MS);
    if (from.getTime() >= to.getTime()) throw new UsageError('--from must be earlier than --to');

    const devices = args.all
      ? await sql<DeviceRow[]>`select "Id" as id, "DeviceCode" as code, "Status" as status, "IsDeleted" as "isDeleted" from "Devices" order by "Id"`
      : await sql<DeviceRow[]>`select "Id" as id, "DeviceCode" as code, "Status" as status, "IsDeleted" as "isDeleted" from "Devices" where "DeviceCode" in ${sql(args.devices)} order by "Id"`;
    const missing = args.devices.filter((code) => !devices.some((d) => d.code === code));
    if (missing.length > 0) throw new UsageError(`unknown device code(s): ${missing.join(', ')}`);

    const settings = await loadSettings(sql, from, to);
    console.log(`Range ${formatInstant(from, TIME_ZONE)} to ${formatInstant(to, TIME_ZONE)} (${TIME_ZONE}), ${devices.length} device(s)`);
    console.log(
      `Settings: debounce ${settings.session.debounceMinutes} min, merge gap ${settings.session.mergeGapMinutes} min, unknown max ${settings.session.unknownMaxMinutes} min, max segment ${settings.session.maxSegmentHours} h, slack ${SWEEP_SLACK_SECONDS} s`,
    );
    for (const row of settings.changed) {
      console.log(`WARN setting ${row.key} changed at ${formatInstant(row.updatedAt, TIME_ZONE)} inside the range; the check uses current values`);
    }
    if (to.getTime() < now.getTime()) console.log('NOTE range ends before now, so V7 is not evaluated and V6 measures open sessions to now with the current camera state');
    await warnAboutStoredGap(sql, from, to);

    let violationCount = 0;
    let skipped = 0;
    for (const device of devices) {
      const input = await loadInput(sql, device, { from, to }, now, settings);
      if (args.all && input.history.length === 0 && input.sessions.length === 0) {
        skipped++;
        continue;
      }
      console.log('');
      for (const line of formatTimeline(input, TIME_ZONE)) console.log(line);
      const violations = verifySessionsInRange(input, to);
      if (violations.length === 0) console.log('PASS');
      for (const v of violations) console.log(`FAIL ${v.rule} session=${v.sessionId ?? '-'} ${v.detail}`);
      violationCount += violations.length;
    }
    if (skipped > 0) console.log(`\nSkipped ${skipped} device(s) with no status changes or sessions in the range`);
    console.log(violationCount === 0 ? '\nResult: PASS' : `\nResult: FAIL (${violationCount} violation(s))`);
    return violationCount === 0 ? 0 : 1;
  } finally {
    await sql.end();
  }
}

main()
  .then((code) => process.exit(code))
  .catch((error: unknown) => {
    if (error instanceof UsageError) {
      console.error(error.message);
      console.error(USAGE);
      process.exit(2);
    }
    console.error(errorMessage(error));
    process.exit(3);
  });
