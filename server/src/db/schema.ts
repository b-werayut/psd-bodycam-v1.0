import {
  type AnyPgColumn,
  bigint,
  boolean,
  char,
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  smallint,
  text,
  unique,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import {
  auditActor,
  bindUsersIdColumn,
  createdAt,
  fk,
  notDeleted,
  pkId,
  ref,
  softDelete,
  tstz,
  updatedAt,
  userRef,
} from './columns';

export const Roles = pgTable('Roles', {
  Id: pkId(),
  Code: varchar('Code', { length: 30 }).notNull().unique('UQ_Roles_Code'),
  Name: varchar('Name', { length: 100 }).notNull(),
  Description: varchar('Description', { length: 300 }),
  IsSystem: boolean('IsSystem').notNull().default(true),
  CreatedAt: createdAt(),
  UpdatedAt: updatedAt(),
});

export const Users = pgTable(
  'Users',
  {
    Id: pkId(),
    Username: varchar('Username', { length: 50 }).notNull(),
    PasswordHash: varchar('PasswordHash', { length: 255 }),
    Email: varchar('Email', { length: 200 }),
    Phone: varchar('Phone', { length: 30 }),
    BookingEmployeeRef: varchar('BookingEmployeeRef', { length: 64 }),
    EmployeeCode: varchar('EmployeeCode', { length: 32 }),
    PinHash: varchar('PinHash', { length: 255 }),
    PinSetAt: tstz('PinSetAt'),
    SelfServiceFailedCount: smallint('SelfServiceFailedCount').notNull().default(0),
    SelfServiceLockedAt: tstz('SelfServiceLockedAt'),
    LastSelfResetAt: tstz('LastSelfResetAt'),
    SetupCodeHash: varchar('SetupCodeHash', { length: 255 }),
    SetupCodeExpiresAt: tstz('SetupCodeExpiresAt'),
    SetupCodeAttempts: smallint('SetupCodeAttempts').notNull().default(0),
    SetupCodeRequestedAt: tstz('SetupCodeRequestedAt'),
    FirstName: varchar('FirstName', { length: 200 }).notNull(),
    LastName: varchar('LastName', { length: 200 }).notNull(),
    AzureObjectId: varchar('AzureObjectId', { length: 64 }),
    RoleId: ref('RoleId', () => Roles.Id).notNull(),
    Status: smallint('Status').notNull().default(1),
    FailedLoginCount: smallint('FailedLoginCount').notNull().default(0),
    LockedUntil: tstz('LockedUntil'),
    LastLoginAt: tstz('LastLoginAt'),
    CreatedAt: createdAt(),
    UpdatedAt: updatedAt(),
    ...auditActor(),
    ...softDelete(),
  },
  (t) => [
    index('IX_Users_Role').on(t.RoleId),
    uniqueIndex('UQ_Users_Username').on(sql`lower(${t.Username})`).where(notDeleted(t)),
    uniqueIndex('UQ_Users_Email').on(sql`lower(${t.Email})`).where(notDeleted(t)),
    uniqueIndex('UQ_Users_AzureObjectId').on(t.AzureObjectId).where(notDeleted(t)),
    uniqueIndex('UQ_Users_BookingEmployeeRef').on(t.BookingEmployeeRef).where(notDeleted(t)),
    uniqueIndex('UQ_Users_EmployeeCode').on(sql`lower(${t.EmployeeCode})`).where(notDeleted(t)),
    check('CK_Users_SetupCode', sql`(${t.SetupCodeHash} is null) = (${t.SetupCodeExpiresAt} is null)`),
  ],
);

bindUsersIdColumn(() => Users.Id);

export const Permissions = pgTable(
  'Permissions',
  {
    Id: pkId(),
    Code: varchar('Code', { length: 100 }).notNull().unique('UQ_Permissions_Code'),
    Resource: varchar('Resource', { length: 50 }).notNull(),
    Action: varchar('Action', { length: 30 }).notNull(),
    Description: varchar('Description', { length: 300 }),
    CreatedAt: createdAt(),
  },
  (t) => [index('IX_Permissions_Resource').on(t.Resource)],
);

export const RolePermissions = pgTable(
  'RolePermissions',
  {
    RoleId: ref('RoleId', () => Roles.Id).notNull(),
    PermissionId: ref('PermissionId', () => Permissions.Id).notNull(),
    CreatedAt: createdAt(),
  },
  (t) => [
    primaryKey({ name: 'PK_RolePermissions', columns: [t.RoleId, t.PermissionId] }),
    index('IX_RolePermissions_Permission').on(t.PermissionId),
  ],
);

export const UserDevices = pgTable(
  'UserDevices',
  {
    Id: pkId(),
    UserId: ref('UserId', () => Users.Id).notNull(),
    InstallationId: varchar('InstallationId', { length: 100 }).notNull(),
    Platform: smallint('Platform').notNull(),
    DeviceName: varchar('DeviceName', { length: 100 }),
    PushEnabled: boolean('PushEnabled').notNull().default(true),
    IsRevoked: boolean('IsRevoked').notNull().default(false),
    LastSeenAt: tstz('LastSeenAt'),
    PublicKey: text('PublicKey'),
    RecoveryPublicKey: text('RecoveryPublicKey'),
    BoundAt: tstz('BoundAt'),
    PinFailedCount: smallint('PinFailedCount').notNull().default(0),
    PinLockedAt: tstz('PinLockedAt'),
    LastNonce: char('LastNonce', { length: 64 }),
    CreatedAt: createdAt(),
  },
  (t) => [
    uniqueIndex('UQ_UserDevices_User_Installation').on(t.UserId, t.InstallationId),
    index('IX_UserDevices_User').on(t.UserId, t.IsRevoked),
    check(
      'CK_UserDevices_Keys',
      sql`(${t.BoundAt} is null) = (${t.PublicKey} is null) and (${t.BoundAt} is null) = (${t.RecoveryPublicKey} is null)`,
    ),
  ],
);

export const AuthCodeRequests = pgTable(
  'AuthCodeRequests',
  {
    Id: pkId(),
    UserId: ref('UserId', () => Users.Id).notNull(),
    Purpose: smallint('Purpose').notNull(),
    Status: smallint('Status').notNull(),
    InstallationId: varchar('InstallationId', { length: 100 }).notNull(),
    Platform: smallint('Platform'),
    DeviceName: varchar('DeviceName', { length: 100 }),
    PushToken: varchar('PushToken', { length: 512 }),
    CodeHash: varchar('CodeHash', { length: 255 }),
    CodeSealed: text('CodeSealed'),
    CodeAttempts: smallint('CodeAttempts').notNull().default(0),
    CodeExpiresAt: tstz('CodeExpiresAt'),
    RequestExpiresAt: tstz('RequestExpiresAt'),
    PushStatus: smallint('PushStatus').notNull().default(1),
    PushAttempts: smallint('PushAttempts').notNull().default(0),
    DecidedBy: ref('DecidedBy', () => Users.Id),
    DecidedAt: tstz('DecidedAt'),
    UsedAt: tstz('UsedAt'),
    CreatedAt: createdAt(),
  },
  (t) => [
    index('IX_AuthCode_User').on(t.UserId),
    uniqueIndex('UX_AuthCode_OpenPerUser').on(t.UserId, t.Purpose).where(sql`${t.Status} in (1, 2)`),
    index('IX_AuthCode_Pending').on(t.Status, t.CreatedAt).where(sql`${t.Status} = 1`),
    index('IX_AuthCode_DecidedBy').on(t.DecidedBy).where(sql`${t.DecidedBy} is not null`),
    index('IX_AuthCode_PushPending').on(t.CreatedAt).where(sql`${t.PushStatus} = 1`),
    check('CK_AuthCode_Purpose', sql`${t.Purpose} in (1, 2)`),
    check('CK_AuthCode_Status', sql`${t.Status} between 1 and 6`),
    check('CK_AuthCode_PushStatus', sql`${t.PushStatus} in (1, 2, 3, 4)`),
  ],
);

export const RefreshTokens = pgTable(
  'RefreshTokens',
  {
    Id: pkId(),
    UserId: ref('UserId', () => Users.Id).notNull(),
    TokenHash: char('TokenHash', { length: 64 }).notNull().unique('UQ_RefreshTokens_TokenHash'),
    ExpiresAt: tstz('ExpiresAt').notNull(),
    RevokedAt: tstz('RevokedAt'),
    ReplacedByTokenId: ref('ReplacedByTokenId', (): AnyPgColumn => RefreshTokens.Id),
    ReplacedAt: tstz('ReplacedAt'),
    UserDeviceId: ref('UserDeviceId', () => UserDevices.Id),
    CreatedAt: createdAt(),
  },
  (t) => [
    index('IX_RefreshTokens_User').on(t.UserId, t.ExpiresAt),
    index('IX_RefreshTokens_UserDevice').on(t.UserDeviceId),
  ],
);

export const PushTokens = pgTable(
  'PushTokens',
  {
    Id: pkId(),
    UserId: ref('UserId', () => Users.Id).notNull(),
    UserDeviceId: ref('UserDeviceId', () => UserDevices.Id),
    Token: varchar('Token', { length: 512 }).notNull().unique('UQ_PushTokens_Token'),
    Platform: smallint('Platform'),
    IsRevoked: boolean('IsRevoked').notNull().default(false),
    FailureCount: smallint('FailureCount').notNull().default(0),
    LastUsedAt: tstz('LastUsedAt'),
    CreatedAt: createdAt(),
  },
  (t) => [
    index('IX_PushTokens_User').on(t.UserId, t.IsRevoked),
    index('IX_PushTokens_UserDevice').on(t.UserDeviceId),
  ],
);

export const Notifications = pgTable(
  'Notifications',
  {
    Id: pkId(),
    UserId: ref('UserId', () => Users.Id).notNull(),
    NotificationType: smallint('NotificationType').notNull(),
    Title: varchar('Title', { length: 200 }).notNull(),
    Body: varchar('Body', { length: 500 }).notNull(),
    Data: jsonb('Data').notNull().default({}),
    PushStatus: smallint('PushStatus').notNull().default(1),
    PushAttempts: smallint('PushAttempts').notNull().default(0),
    SentAt: tstz('SentAt'),
    ReadAt: tstz('ReadAt'),
    CreatedAt: createdAt(),
  },
  (t) => [
    index('IX_Notif_Unread').on(t.UserId).where(sql`${t.ReadAt} is null`),
    index('IX_Notif_User_Created').on(t.UserId, t.CreatedAt.desc()),
    index('IX_Notif_PushPending').on(t.CreatedAt).where(sql`${t.PushStatus} = 1`),
    uniqueIndex('UQ_Notif_TeamJob')
      .on(t.UserId, sql`(${t.Data}->>'workOrderId')`)
      .where(sql`${t.NotificationType} = 1`),
    check('CK_Notif_PushStatus', sql`${t.PushStatus} in (1, 2, 3, 4)`),
  ],
);

export const Settings = pgTable('Settings', {
  Id: pkId(),
  SettingKey: varchar('SettingKey', { length: 100 }).notNull().unique('UQ_Settings_Key'),
  SettingValue: text('SettingValue'),
  ValueType: smallint('ValueType').notNull(),
  Category: varchar('Category', { length: 50 }),
  Description: varchar('Description', { length: 500 }),
  IsSystem: boolean('IsSystem').notNull().default(false),
  UpdatedAt: updatedAt(),
  UpdatedBy: userRef('UpdatedBy'),
});

export const Teams = pgTable(
  'Teams',
  {
    Id: pkId(),
    Code: varchar('Code', { length: 64 }).notNull(),
    Name: varchar('Name', { length: 200 }).notNull(),
    BookingTeamRef: varchar('BookingTeamRef', { length: 64 }),
    IsActive: boolean('IsActive').notNull().default(true),
    CreatedAt: createdAt(),
    UpdatedAt: updatedAt(),
    ...auditActor(),
    ...softDelete(),
  },
  (t) => [
    uniqueIndex('UQ_Teams_Code').on(t.Code).where(notDeleted(t)),
    uniqueIndex('UQ_Teams_BookingRef')
      .on(t.BookingTeamRef)
      .where(sql`${t.BookingTeamRef} is not null and ${t.IsDeleted} = false`),
  ],
);

export const TeamMembers = pgTable(
  'TeamMembers',
  {
    Id: pkId(),
    TeamId: ref('TeamId', () => Teams.Id).notNull(),
    UserId: ref('UserId', () => Users.Id).notNull(),
    Role: smallint('Role').notNull(),
    ValidFrom: tstz('ValidFrom').notNull(),
    ValidTo: tstz('ValidTo'),
    AssignedBy: userRef('AssignedBy'),
    Note: varchar('Note', { length: 500 }),
    CreatedAt: createdAt(),
  },
  (t) => [
    check('CK_TeamMembers_Window', sql`${t.ValidTo} is null or ${t.ValidTo} > ${t.ValidFrom}`),
    uniqueIndex('UQ_TeamMembers_ActiveLeader').on(t.TeamId).where(sql`${t.Role} = 1 and ${t.ValidTo} is null`),
    uniqueIndex('UQ_TeamMembers_ActiveUser').on(t.UserId).where(sql`${t.ValidTo} is null`),
    index('IX_TeamMembers_Team').on(t.TeamId, t.ValidFrom.desc()),
  ],
);

export const Devices = pgTable(
  'Devices',
  {
    Id: pkId(),
    DeviceCode: varchar('DeviceCode', { length: 30 }).notNull(),
    VendorDeviceId: varchar('VendorDeviceId', { length: 64 }).notNull(),
    Name: varchar('Name', { length: 200 }),
    Model: varchar('Model', { length: 100 }),
    SerialNo: varchar('SerialNo', { length: 100 }),
    Firmware: varchar('Firmware', { length: 100 }),
    SimNumber: varchar('SimNumber', { length: 30 }),
    Kind: smallint('Kind').notNull(),
    Status: smallint('Status').notNull().default(1),
    StreamingEnabled: boolean('StreamingEnabled').notNull().default(true),
    VendorSeenAt: tstz('VendorSeenAt'),
    VendorMissingSince: tstz('VendorMissingSince'),
    CreatedAt: createdAt(),
    UpdatedAt: updatedAt(),
    ...auditActor(),
    ...softDelete(),
  },
  (t) => [
    uniqueIndex('UQ_Devices_Code').on(t.DeviceCode).where(notDeleted(t)),
    uniqueIndex('UQ_Devices_VendorId').on(t.VendorDeviceId),
    index('IX_Devices_Status').on(t.Status),
  ],
);

export const DeviceState = pgTable(
  'DeviceState',
  {
    DeviceId: ref('DeviceId', () => Devices.Id).primaryKey(),
    PlatformState: smallint('PlatformState'),
    StateSince: tstz('StateSince'),
    LastObservedAt: tstz('LastObservedAt'),
    LastOnlineObservedAt: tstz('LastOnlineObservedAt'),
    LastSource: smallint('LastSource'),
    StateSource: smallint('StateSource'),
    StateSourceObservedAt: tstz('StateSourceObservedAt'),
    LastFixAt: tstz('LastFixAt'),
    LastLat: doublePrecision('LastLat'),
    LastLng: doublePrecision('LastLng'),
    LastSpeedKph: real('LastSpeedKph'),
    LastHeading: smallint('LastHeading'),
    LastFixValid: boolean('LastFixValid'),
    LastBatteryPercent: smallint('LastBatteryPercent'),
    IsAtDepot: boolean('IsAtDepot'),
    ObservationGapFrom: tstz('ObservationGapFrom'),
    ObservationGapUntil: tstz('ObservationGapUntil'),
    UpdatedAt: updatedAt(),
  },
  (t) => [index('IX_DeviceState_PlatformState').on(t.PlatformState)],
);

export const DeviceStatusHistory = pgTable(
  'DeviceStatusHistory',
  {
    Id: pkId(),
    DeviceId: ref('DeviceId', () => Devices.Id).notNull(),
    FromState: smallint('FromState'),
    ToState: smallint('ToState').notNull(),
    ObservedAt: tstz('ObservedAt').notNull(),
    Source: smallint('Source').notNull(),
    CreatedAt: createdAt(),
  },
  (t) => [index('IX_DeviceStatusHistory_Device').on(t.DeviceId, t.ObservedAt.desc())],
);

export const Depots = pgTable(
  'Depots',
  {
    Id: pkId(),
    Code: varchar('Code', { length: 30 }).notNull(),
    Name: varchar('Name', { length: 200 }).notNull(),
    Lat: doublePrecision('Lat').notNull(),
    Lng: doublePrecision('Lng').notNull(),
    RadiusM: integer('RadiusM').notNull().default(150),
    IsActive: boolean('IsActive').notNull().default(true),
    CreatedAt: createdAt(),
    UpdatedAt: updatedAt(),
    ...auditActor(),
    ...softDelete(),
  },
  (t) => [
    uniqueIndex('UQ_Depots_Code').on(t.Code).where(notDeleted(t)),
    check('CK_Depots_Radius', sql`${t.RadiusM} between 20 and 2000`),
  ],
);

export const Alerts = pgTable(
  'Alerts',
  {
    Id: pkId(),
    AlertType: smallint('AlertType').notNull(),
    Severity: smallint('Severity').notNull(),
    Status: smallint('Status').notNull().default(1),
    DeviceId: ref('DeviceId', () => Devices.Id),
    TeamId: ref('TeamId', () => Teams.Id),
    WorkOrderId: ref('WorkOrderId', () => WorkOrders.Id),
    TrackingSessionId: fk('TrackingSessionId'),
    BookingJobId: ref('BookingJobId', () => BookingJobs.Id),
    Title: varchar('Title', { length: 200 }),
    Message: text('Message'),
    Data: jsonb('Data'),
    DedupeKey: varchar('DedupeKey', { length: 150 }),
    OccurredAt: tstz('OccurredAt').notNull().defaultNow(),
    AcknowledgedAt: tstz('AcknowledgedAt'),
    AcknowledgedBy: userRef('AcknowledgedBy'),
    ResolvedAt: tstz('ResolvedAt'),
    ResolvedBy: userRef('ResolvedBy'),
  },
  (t) => [
    uniqueIndex('UQ_Alerts_OpenDedupe').on(t.DedupeKey).where(sql`${t.Status} in (1, 2)`),
    index('IX_Alerts_Status').on(t.Status, t.Severity, t.OccurredAt.desc()),
    index('IX_Alerts_WorkOrder').on(t.WorkOrderId).where(sql`${t.WorkOrderId} is not null`),
    index('IX_Alerts_BookingJob').on(t.BookingJobId).where(sql`${t.BookingJobId} is not null`),
  ],
);

export const IntegrationInbox = pgTable(
  'IntegrationInbox',
  {
    Id: pkId(),
    Source: varchar('Source', { length: 30 }).notNull(),
    ExternalEventId: varchar('ExternalEventId', { length: 200 }).notNull(),
    EventType: varchar('EventType', { length: 50 }),
    Channel: smallint('Channel').notNull().default(1),
    Payload: jsonb('Payload').notNull(),
    ReceivedAt: tstz('ReceivedAt').notNull().defaultNow(),
    Status: smallint('Status').notNull(),
    Attempts: smallint('Attempts').notNull().default(0),
    LastError: text('LastError'),
    ProcessedAt: tstz('ProcessedAt'),
  },
  (t) => [
    uniqueIndex('UQ_Inbox_Event').on(t.Source, t.ExternalEventId),
    index('IX_Inbox_Pending')
      .on(t.Status, t.ReceivedAt)
      .where(sql`${t.Status} in (1, 3)`),
  ],
);

export const IntegrationSyncState = pgTable(
  'IntegrationSyncState',
  {
    Source: varchar('Source', { length: 30 }).notNull(),
    Resource: varchar('Resource', { length: 50 }).notNull(),
    LastReceivedAt: tstz('LastReceivedAt'),
    LastAttemptAt: tstz('LastAttemptAt'),
    LastSuccessAt: tstz('LastSuccessAt'),
    LastFullSyncAt: tstz('LastFullSyncAt'),
    LastErrorAt: tstz('LastErrorAt'),
    LastError: text('LastError'),
    ConsecutiveFailures: integer('ConsecutiveFailures').notNull().default(0),
    BreakerOpenUntil: tstz('BreakerOpenUntil'),
  },
  (t) => [primaryKey({ name: 'PK_IntegrationSyncState', columns: [t.Source, t.Resource] })],
);

export const IntegrationCallLogs = pgTable(
  'IntegrationCallLogs',
  {
    Id: pkId(),
    Source: varchar('Source', { length: 30 }).notNull(),
    Direction: smallint('Direction').notNull(),
    Operation: varchar('Operation', { length: 50 }).notNull(),
    HttpMethod: varchar('HttpMethod', { length: 10 }),
    Url: varchar('Url', { length: 500 }),
    HttpStatus: smallint('HttpStatus'),
    LatencyMs: integer('LatencyMs'),
    CorrelationId: varchar('CorrelationId', { length: 64 }),
    Outcome: smallint('Outcome').notNull(),
    ErrorMessage: varchar('ErrorMessage', { length: 1000 }),
    RequestExcerpt: text('RequestExcerpt'),
    ResponseExcerpt: text('ResponseExcerpt'),
    OccurredAt: tstz('OccurredAt').notNull().defaultNow(),
  },
  (t) => [
    index('IX_CallLogs_Source_Time').on(t.Source, t.OccurredAt.desc()),
    index('IX_CallLogs_Outcome_Time').on(t.Outcome, t.OccurredAt.desc()),
  ],
);

export const BookingJobs = pgTable(
  'BookingJobs',
  {
    Id: pkId(),
    SourceSystem: varchar('SourceSystem', { length: 30 }).notNull().default('BOOKING'),
    ExternalJobId: varchar('ExternalJobId', { length: 100 }).notNull(),
    ExternalJobNo: varchar('ExternalJobNo', { length: 50 }),
    DoNo: varchar('DoNo', { length: 50 }),
    ShNo: varchar('ShNo', { length: 50 }),
    ExternalVersion: varchar('ExternalVersion', { length: 100 }),
    ExternalUpdatedAt: tstz('ExternalUpdatedAt'),
    Status: smallint('Status').notNull(),
    RawStatus: varchar('RawStatus', { length: 50 }),
    Title: varchar('Title', { length: 300 }),
    BookingTeamRef: varchar('BookingTeamRef', { length: 64 }),
    TeamId: ref('TeamId', () => Teams.Id),
    BookingLeaderRef: varchar('BookingLeaderRef', { length: 64 }),
    LeaderUserId: userRef('LeaderUserId'),
    ScheduledDate: date('ScheduledDate', { mode: 'string' }),
    PlannedStartAt: tstz('PlannedStartAt'),
    PlannedEndAt: tstz('PlannedEndAt'),
    BookingCheckInAt: tstz('BookingCheckInAt'),
    BookingCheckOutAt: tstz('BookingCheckOutAt'),
    DeviceRefs: varchar('DeviceRefs', { length: 64 }).array(),
    SiteName: varchar('SiteName', { length: 300 }),
    SiteAddress: varchar('SiteAddress', { length: 1000 }),
    SiteLat: doublePrecision('SiteLat'),
    SiteLng: doublePrecision('SiteLng'),
    Raw: jsonb('Raw').notNull(),
    PayloadHash: char('PayloadHash', { length: 64 }).notNull(),
    MappingIssues: smallint('MappingIssues').array(),
    FirstSyncedAt: tstz('FirstSyncedAt').notNull().defaultNow(),
    LastSyncedAt: tstz('LastSyncedAt').notNull().defaultNow(),
    SourceMissingSince: tstz('SourceMissingSince'),
  },
  (t) => [
    uniqueIndex('UQ_BookingJobs_External').on(t.SourceSystem, t.ExternalJobId),
    index('IX_BookingJobs_DeviceRefs').using('gin', t.DeviceRefs),
    index('IX_BookingJobs_TeamRef_Start').on(t.BookingTeamRef, t.PlannedStartAt),
    index('IX_BookingJobs_LeaderRef_Start').on(t.BookingLeaderRef, t.PlannedStartAt),
    index('IX_BookingJobs_Team_Start').on(t.TeamId, t.PlannedStartAt),
    index('IX_BookingJobs_Status_Start').on(t.Status, t.PlannedStartAt),
    index('IX_BookingJobs_ScheduledDate').on(t.ScheduledDate),
    index('IX_BookingJobs_LastSyncedAt').on(t.LastSyncedAt),
    index('IX_BookingJobs_DoNo').on(t.DoNo).where(sql`${t.DoNo} is not null`),
    index('IX_BookingJobs_ShNo').on(t.ShNo).where(sql`${t.ShNo} is not null`),
    check(
      'CK_BookingJobs_Window',
      sql`${t.PlannedEndAt} is null or ${t.PlannedStartAt} is null or ${t.PlannedEndAt} >= ${t.PlannedStartAt}`,
    ),
  ],
);

export const WorkOrders = pgTable(
  'WorkOrders',
  {
    Id: pkId(),
    WorkOrderNo: varchar('WorkOrderNo', { length: 30 }).notNull(),
    Title: varchar('Title', { length: 300 }).notNull(),
    Status: smallint('Status').notNull().default(6),
    CloseReason: smallint('CloseReason'),
    BookingJobId: ref('BookingJobId', () => BookingJobs.Id).notNull(),
    TeamId: ref('TeamId', () => Teams.Id),
    LeaderUserId: userRef('LeaderUserId'),
    OpenedAt: tstz('OpenedAt'),
    LastActivityAt: tstz('LastActivityAt'),
    ClosedAt: tstz('ClosedAt'),
    NeedsReview: boolean('NeedsReview').notNull().default(false),
    ReviewReasons: smallint('ReviewReasons').array(),
    Note: varchar('Note', { length: 2000 }),
    RowVersion: integer('RowVersion').notNull().default(1),
    CreatedAt: createdAt(),
    UpdatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('UQ_WO_No').on(t.WorkOrderNo),
    unique('UQ_WO_BookingJob').on(t.BookingJobId),
    index('IX_WO_Status_Opened').on(t.Status, t.OpenedAt.desc()),
    index('IX_WO_Team_Opened').on(t.TeamId, t.OpenedAt.desc()),
    index('IX_WO_LeaderUser').on(t.LeaderUserId).where(sql`${t.LeaderUserId} is not null`),
    check('CK_WO_Closed', sql`(${t.Status} in (2, 3)) = (${t.ClosedAt} is not null)`),
  ],
);

export const WorkOrderEvents = pgTable(
  'WorkOrderEvents',
  {
    Id: pkId(),
    WorkOrderId: ref('WorkOrderId', () => WorkOrders.Id).notNull(),
    EventType: smallint('EventType').notNull(),
    FromStatus: smallint('FromStatus'),
    ToStatus: smallint('ToStatus'),
    Source: smallint('Source').notNull(),
    ActorUserId: userRef('ActorUserId'),
    TrackingSessionId: fk('TrackingSessionId'),
    BookingJobId: ref('BookingJobId', () => BookingJobs.Id),
    Reason: varchar('Reason', { length: 500 }),
    Detail: jsonb('Detail'),
    OccurredAt: tstz('OccurredAt').notNull().defaultNow(),
  },
  (t) => [
    index('IX_WOEvents_WO_Time').on(t.WorkOrderId, t.OccurredAt),
    index('IX_WOEvents_BookingJob').on(t.BookingJobId).where(sql`${t.BookingJobId} is not null`),
  ],
);

export const WorkOrderCounters = pgTable('WorkOrderCounters', {
  Period: char('Period', { length: 6 }).primaryKey(),
  LastValue: integer('LastValue').notNull(),
});

export const StreamingSessions = pgTable('StreamingSessions', {
  Id: pkId(),
  DeviceId: ref('DeviceId', () => Devices.Id).notNull(),
  Channel: smallint('Channel').notNull().default(1),
  UserId: ref('UserId', () => Users.Id).notNull(),
  UserDeviceId: ref('UserDeviceId', () => UserDevices.Id),
  SessionToken: varchar('SessionToken', { length: 64 }).notNull().unique('UQ_Stream_Token'),
  Protocol: smallint('Protocol'),
  SessionType: smallint('SessionType').notNull().default(1),
  PlaybackStartAt: tstz('PlaybackStartAt'),
  PlaybackEndAt: tstz('PlaybackEndAt'),
  Status: smallint('Status').notNull().default(1),
  VendorSessionId: varchar('VendorSessionId', { length: 64 }),
  RequestedAt: tstz('RequestedAt').notNull().defaultNow(),
  StartedAt: tstz('StartedAt'),
  LastAccessAt: tstz('LastAccessAt'),
  EndedAt: tstz('EndedAt'),
  DurationSeconds: integer('DurationSeconds'),
  EndReason: smallint('EndReason'),
  ErrorMessage: varchar('ErrorMessage', { length: 500 }),
  CreatedAt: createdAt(),
}, (t) => [
  index('IX_Stream_User_Status').on(t.UserId, t.Status),
  index('IX_Stream_Device_Started').on(t.DeviceId, t.StartedAt),
  index('IX_Stream_Status').on(t.Status),
  index('IX_Stream_UserDevice').on(t.UserDeviceId).where(sql`${t.UserDeviceId} is not null`),
]);

export const TalkSessions = pgTable(
  'TalkSessions',
  {
    Id: pkId(),
    DeviceId: ref('DeviceId', () => Devices.Id).notNull(),
    UserId: ref('UserId', () => Users.Id).notNull(),
    StreamingSessionId: ref('StreamingSessionId', () => StreamingSessions.Id).notNull(),
    VendorTalkId: varchar('VendorTalkId', { length: 64 }),
    UplinkSampleRate: integer('UplinkSampleRate'),
    FrameMs: smallint('FrameMs'),
    TicketHash: varchar('TicketHash', { length: 64 }),
    TicketExpiresAt: tstz('TicketExpiresAt'),
    Status: smallint('Status').notNull().default(1),
    EndReason: smallint('EndReason'),
    RequestedAt: tstz('RequestedAt').notNull().defaultNow(),
    StartedAt: tstz('StartedAt'),
    LastAccessAt: tstz('LastAccessAt'),
    EndedAt: tstz('EndedAt'),
    DurationSeconds: integer('DurationSeconds'),
    ErrorMessage: varchar('ErrorMessage', { length: 500 }),
    CreatedAt: createdAt(),
  },
  (t) => [
    index('IX_Talk_Device').on(t.DeviceId, t.RequestedAt),
    index('IX_Talk_User').on(t.UserId, t.RequestedAt),
    index('IX_Talk_StreamingSession').on(t.StreamingSessionId),
    uniqueIndex('UX_Talk_Device_Open').on(t.DeviceId).where(sql`${t.Status} in (1, 2)`),
    uniqueIndex('UX_Talk_User_Open').on(t.UserId).where(sql`${t.Status} in (1, 2)`),
    uniqueIndex('UX_Talk_Ticket').on(t.TicketHash),
  ],
);

export const EvidenceExports = pgTable(
  'EvidenceExports',
  {
    Id: pkId(),
    DeviceId: ref('DeviceId', () => Devices.Id).notNull(),
    Channel: smallint('Channel').notNull().default(1),
    WorkOrderId: ref('WorkOrderId', () => WorkOrders.Id),
    StartAt: tstz('StartAt').notNull(),
    EndAt: tstz('EndAt').notNull(),
    Status: smallint('Status').notNull().default(1),
    Progress: smallint('Progress').notNull().default(0),
    MediaSeconds: integer('MediaSeconds'),
    FilePath: varchar('FilePath', { length: 500 }),
    FileName: varchar('FileName', { length: 200 }),
    FileSizeBytes: bigint('FileSizeBytes', { mode: 'bigint' }),
    Checksum: varchar('Checksum', { length: 64 }),
    ErrorMessage: varchar('ErrorMessage', { length: 500 }),
    RequestedBy: userRef('RequestedBy').notNull(),
    RequestedAt: tstz('RequestedAt').notNull().defaultNow(),
    StartedAt: tstz('StartedAt'),
    CompletedAt: tstz('CompletedAt'),
    ExpiresAt: tstz('ExpiresAt'),
    CreatedAt: createdAt(),
    UpdatedAt: updatedAt(),
  },
  (t) => [
    index('IX_EvidenceExport_Range').on(t.DeviceId, t.Channel, t.StartAt, t.EndAt),
    index('IX_EvidenceExport_Status').on(t.Status, t.ExpiresAt),
    index('IX_EvidenceExport_User').on(t.RequestedBy, t.RequestedAt),
    index('IX_EvidenceExport_WorkOrder').on(t.WorkOrderId).where(sql`${t.WorkOrderId} is not null`),
  ],
);

export const GpsExports = pgTable(
  'GpsExports',
  {
    Id: pkId(),
    Status: smallint('Status').notNull().default(1),
    Progress: smallint('Progress').notNull().default(0),
    DeviceIds: bigint('DeviceIds', { mode: 'bigint' }).array().notNull(),
    FromDate: date('FromDate', { mode: 'string' }).notNull(),
    ToDate: date('ToDate', { mode: 'string' }).notNull(),
    StartAt: tstz('StartAt').notNull(),
    EndAt: tstz('EndAt').notNull(),
    RowCount: bigint('RowCount', { mode: 'bigint' }),
    FilePath: varchar('FilePath', { length: 500 }),
    FileName: varchar('FileName', { length: 200 }),
    FileSizeBytes: bigint('FileSizeBytes', { mode: 'bigint' }),
    Checksum: varchar('Checksum', { length: 64 }),
    ErrorMessage: varchar('ErrorMessage', { length: 500 }),
    RequestedBy: userRef('RequestedBy').notNull(),
    RequestedAt: tstz('RequestedAt').notNull().defaultNow(),
    StartedAt: tstz('StartedAt'),
    CompletedAt: tstz('CompletedAt'),
    ExpiresAt: tstz('ExpiresAt'),
    CreatedAt: createdAt(),
    UpdatedAt: updatedAt(),
  },
  (t) => [
    index('IX_GpsExport_User').on(t.RequestedBy, t.RequestedAt),
    index('IX_GpsExport_Status').on(t.Status, t.ExpiresAt),
    check('CK_GpsExport_Range', sql`${t.FromDate} <= ${t.ToDate}`),
    check('CK_GpsExport_Devices', sql`cardinality(${t.DeviceIds}) between 1 and 30`),
    check('CK_GpsExport_Status', sql`${t.Status} in (1, 2, 3, 4, 5)`),
  ],
);

export const TrackingSessions = pgTable(
  'TrackingSessions',
  {
    Id: pkId(),
    DeviceId: ref('DeviceId', () => Devices.Id).notNull(),
    TeamId: ref('TeamId', () => Teams.Id),
    WorkOrderId: ref('WorkOrderId', () => WorkOrders.Id),
    StartedAt: tstz('StartedAt').notNull(),
    EndedAt: tstz('EndedAt'),
    StartInferred: smallint('StartInferred').notNull().default(1),
    EndReason: smallint('EndReason'),
    MatchState: smallint('MatchState').notNull().default(2),
    Classification: smallint('Classification'),
    ClassifiedAt: tstz('ClassifiedAt'),
    PrevSessionId: ref('PrevSessionId', (): AnyPgColumn => TrackingSessions.Id),
    RecordedSeconds: integer('RecordedSeconds'),
    RecordingIndexedAt: tstz('RecordingIndexedAt'),
    CreatedAt: createdAt(),
    UpdatedAt: updatedAt(),
  },
  (t) => [
    check('CK_TS_Window', sql`${t.EndedAt} is null or ${t.EndedAt} > ${t.StartedAt}`),
    check(
      'CK_TS_Attached',
      sql`(${t.MatchState} = 1 and ${t.WorkOrderId} is not null) or (${t.MatchState} <> 1 and ${t.WorkOrderId} is null)`,
    ),
    uniqueIndex('UQ_TS_OpenPerDevice').on(t.DeviceId).where(sql`${t.EndedAt} is null`),
    index('IX_TS_WorkOrder').on(t.WorkOrderId),
    index('IX_TS_PrevSession').on(t.PrevSessionId).where(sql`${t.PrevSessionId} is not null`),
    index('IX_TS_Device').on(t.DeviceId, t.StartedAt.desc()),
    index('IX_TS_Team').on(t.TeamId, t.StartedAt.desc()),
    index('IX_TS_Unresolved').on(t.StartedAt).where(sql`${t.MatchState} in (2, 3)`),
  ],
);
