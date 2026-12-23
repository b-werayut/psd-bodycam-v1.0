import { readFileSync } from 'node:fs';
import postgres from 'postgres';
import { expect, it } from 'vitest';

it('drops Depots and returns sessions classified at a depot to AwaitingMatch', async () => {
  const sql = postgres(process.env.DATABASE_URL as string, { max: 1, onnotice: () => {} });
  try {
    await sql.begin(async (tx) => {
      await tx`create temporary table "Depots" ("Id" integer primary key) on commit drop`;
      await tx`create temporary table "DeviceState" ("DeviceId" integer primary key, "IsAtDepot" boolean) on commit drop`;
      await tx`create temporary table "Settings" ("SettingKey" varchar(100) primary key) on commit drop`;
      await tx`create temporary table "TrackingSessions" (
        "Id" integer primary key,
        "MatchState" smallint not null,
        "Classification" smallint,
        "ClassifiedAt" timestamptz
      ) on commit drop`;
      await tx`insert into "Depots" values (1)`;
      await tx`insert into "DeviceState" values (1, true)`;
      await tx`insert into "Settings" values ('depot.fix-max-age-minutes'), ('session.max-segment-hours')`;
      await tx`insert into "TrackingSessions" values (1, 4, 1, now()), (2, 1, null, null), (3, 3, null, null)`;

      const migration = readFileSync('drizzle/0030_drop_depots.sql', 'utf8');
      for (const statement of migration.split('--> statement-breakpoint')) await tx.unsafe(statement);

      expect([...(await tx`select * from "TrackingSessions" order by "Id"`)]).toEqual([
        { Id: 1, MatchState: 2, Classification: null, ClassifiedAt: null },
        { Id: 2, MatchState: 1, Classification: null, ClassifiedAt: null },
        { Id: 3, MatchState: 3, Classification: null, ClassifiedAt: null },
      ]);
      expect([...(await tx`select * from "Settings"`)]).toEqual([{ SettingKey: 'session.max-segment-hours' }]);
      expect([...(await tx`select * from "DeviceState"`)]).toEqual([{ DeviceId: 1 }]);
      const [remaining] = await tx`select to_regclass('pg_temp."Depots"') as "depots", to_regclass('public."Depots"') as "public"`;
      expect({ ...remaining }).toEqual({ depots: null, public: null });
    });
  } finally {
    await sql.end();
  }
});
