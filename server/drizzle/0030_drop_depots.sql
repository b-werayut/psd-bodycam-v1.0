UPDATE "TrackingSessions"
SET "MatchState" = 2, "Classification" = NULL, "ClassifiedAt" = NULL
WHERE "MatchState" = 4;--> statement-breakpoint
DELETE FROM "Settings" WHERE "SettingKey" = 'depot.fix-max-age-minutes';--> statement-breakpoint
ALTER TABLE "DeviceState" DROP COLUMN "IsAtDepot";--> statement-breakpoint
DROP TABLE "Depots";
