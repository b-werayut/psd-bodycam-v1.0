import { sql } from 'drizzle-orm';
import { bigint, boolean, doublePrecision, jsonb, pgTable, real, smallint, varchar } from 'drizzle-orm/pg-core';
import { tstz } from './columns';
import type { DeviceId, UserId } from './ids';

export const AuditLogs = pgTable('AuditLogs', {
  Id: bigint('Id', { mode: 'bigint' })
    .notNull()
    .default(sql`nextval('"AuditLogs_Id_seq"')`),
  UserId: bigint('UserId', { mode: 'bigint' }).$type<UserId>(),
  ActorUsername: varchar('ActorUsername', { length: 50 }),
  ActorRole: varchar('ActorRole', { length: 30 }),
  Action: varchar('Action', { length: 50 }).notNull(),
  ResourceType: varchar('ResourceType', { length: 50 }),
  ResourceId: bigint('ResourceId', { mode: 'bigint' }),
  Changes: jsonb('Changes'),
  HttpMethod: varchar('HttpMethod', { length: 10 }),
  RequestPath: varchar('RequestPath', { length: 300 }),
  Result: smallint('Result').notNull().default(1),
  Ip: varchar('Ip', { length: 45 }),
  UserAgent: varchar('UserAgent', { length: 300 }),
  CorrelationId: varchar('CorrelationId', { length: 64 }),
  OccurredAt: tstz('OccurredAt').notNull().defaultNow(),
});

export const GpsLocations = pgTable('GpsLocations', {
  DeviceId: bigint('DeviceId', { mode: 'bigint' }).$type<DeviceId>().notNull(),
  RecordedAt: tstz('RecordedAt').notNull(),
  ReceivedAt: tstz('ReceivedAt').notNull().defaultNow(),
  Lat: doublePrecision('Lat').notNull(),
  Lng: doublePrecision('Lng').notNull(),
  SpeedKph: real('SpeedKph'),
  Heading: smallint('Heading'),
  AltitudeM: real('AltitudeM'),
  SatelliteCount: smallint('SatelliteCount'),
  IsValidFix: boolean('IsValidFix').notNull().default(true),
  BatteryPercent: smallint('BatteryPercent'),
});
