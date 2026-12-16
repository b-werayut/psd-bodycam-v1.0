CREATE TABLE "AuthCodeRequests" (
	"Id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "AuthCodeRequests_Id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"UserId" bigint NOT NULL,
	"Purpose" smallint NOT NULL,
	"Status" smallint NOT NULL,
	"InstallationId" varchar(100) NOT NULL,
	"Platform" smallint,
	"DeviceName" varchar(100),
	"PushToken" varchar(512),
	"CodeHash" varchar(255),
	"CodeSealed" text,
	"CodeAttempts" smallint DEFAULT 0 NOT NULL,
	"CodeExpiresAt" timestamp with time zone,
	"RequestExpiresAt" timestamp with time zone,
	"PushStatus" smallint DEFAULT 1 NOT NULL,
	"PushAttempts" smallint DEFAULT 0 NOT NULL,
	"DecidedBy" bigint,
	"DecidedAt" timestamp with time zone,
	"UsedAt" timestamp with time zone,
	"CreatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "CK_AuthCode_Purpose" CHECK ("AuthCodeRequests"."Purpose" in (1, 2)),
	CONSTRAINT "CK_AuthCode_Status" CHECK ("AuthCodeRequests"."Status" between 1 and 6),
	CONSTRAINT "CK_AuthCode_PushStatus" CHECK ("AuthCodeRequests"."PushStatus" in (1, 2, 3, 4))
);
--> statement-breakpoint
ALTER TABLE "UserDevices" ADD COLUMN "PublicKey" text;--> statement-breakpoint
ALTER TABLE "UserDevices" ADD COLUMN "RecoveryPublicKey" text;--> statement-breakpoint
ALTER TABLE "UserDevices" ADD COLUMN "BoundAt" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "UserDevices" ADD COLUMN "PinFailedCount" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "UserDevices" ADD COLUMN "PinLockedAt" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "UserDevices" ADD COLUMN "LastNonce" char(64);--> statement-breakpoint
ALTER TABLE "Users" ADD COLUMN "EmployeeCode" varchar(32);--> statement-breakpoint
ALTER TABLE "Users" ADD COLUMN "PinHash" varchar(255);--> statement-breakpoint
ALTER TABLE "Users" ADD COLUMN "PinSetAt" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "Users" ADD COLUMN "SelfServiceFailedCount" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "Users" ADD COLUMN "SelfServiceLockedAt" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "Users" ADD COLUMN "LastSelfResetAt" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "AuthCodeRequests" ADD CONSTRAINT "AuthCodeRequests_UserId_Users_Id_fk" FOREIGN KEY ("UserId") REFERENCES "public"."Users"("Id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "AuthCodeRequests" ADD CONSTRAINT "AuthCodeRequests_DecidedBy_Users_Id_fk" FOREIGN KEY ("DecidedBy") REFERENCES "public"."Users"("Id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "IX_AuthCode_User" ON "AuthCodeRequests" USING btree ("UserId");--> statement-breakpoint
CREATE UNIQUE INDEX "UX_AuthCode_OpenPerUser" ON "AuthCodeRequests" USING btree ("UserId","Purpose") WHERE "AuthCodeRequests"."Status" in (1, 2);--> statement-breakpoint
CREATE INDEX "IX_AuthCode_Pending" ON "AuthCodeRequests" USING btree ("Status","CreatedAt") WHERE "AuthCodeRequests"."Status" = 1;--> statement-breakpoint
CREATE INDEX "IX_AuthCode_DecidedBy" ON "AuthCodeRequests" USING btree ("DecidedBy") WHERE "AuthCodeRequests"."DecidedBy" is not null;--> statement-breakpoint
CREATE INDEX "IX_AuthCode_PushPending" ON "AuthCodeRequests" USING btree ("CreatedAt") WHERE "AuthCodeRequests"."PushStatus" = 1;--> statement-breakpoint
CREATE UNIQUE INDEX "UQ_Users_EmployeeCode" ON "Users" USING btree (lower("EmployeeCode")) WHERE "Users"."IsDeleted" = false;--> statement-breakpoint
ALTER TABLE "UserDevices" ADD CONSTRAINT "CK_UserDevices_Keys" CHECK (("UserDevices"."BoundAt" is null) = ("UserDevices"."PublicKey" is null) and ("UserDevices"."BoundAt" is null) = ("UserDevices"."RecoveryPublicKey" is null));