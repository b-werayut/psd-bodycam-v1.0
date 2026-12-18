ALTER TABLE "StreamingSessions" ADD COLUMN "DeviceSessionVersion" integer;--> statement-breakpoint
ALTER TABLE "UserDevices" ADD COLUMN "SessionVersion" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
UPDATE "UserDevices" SET "SessionVersion" = 1 WHERE "PinLockedAt" IS NOT NULL;--> statement-breakpoint
UPDATE "RefreshTokens" SET "RevokedAt" = now()
WHERE "RevokedAt" IS NULL AND "UserDeviceId" IN (SELECT "Id" FROM "UserDevices" WHERE "PinLockedAt" IS NOT NULL);
