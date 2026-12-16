ALTER TABLE "Users" ADD COLUMN "SetupCodeHash" varchar(255);--> statement-breakpoint
ALTER TABLE "Users" ADD COLUMN "SetupCodeExpiresAt" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "Users" ADD COLUMN "SetupCodeAttempts" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "Users" ADD CONSTRAINT "CK_Users_SetupCode" CHECK (("Users"."SetupCodeHash" is null) = ("Users"."SetupCodeExpiresAt" is null));