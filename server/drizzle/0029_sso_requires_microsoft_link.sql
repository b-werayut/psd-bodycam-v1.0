ALTER TABLE "Users" ALTER COLUMN "SsoEnabled" SET DEFAULT false;--> statement-breakpoint
UPDATE "Users"
SET "SsoEnabled" = false, "SsoVersion" = "SsoVersion" + 1
WHERE "SsoEnabled" AND "AzureObjectId" IS NULL;--> statement-breakpoint
ALTER TABLE "Users" ADD CONSTRAINT "CK_Users_SsoRequiresAzure" CHECK (not "Users"."SsoEnabled" or "Users"."AzureObjectId" is not null);
