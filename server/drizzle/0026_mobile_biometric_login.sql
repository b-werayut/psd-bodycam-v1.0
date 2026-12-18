ALTER TABLE "UserDevices" ADD COLUMN "BiometricPublicKey" text;--> statement-breakpoint
ALTER TABLE "UserDevices" ADD COLUMN "BiometricChallengeVersion" uuid DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
ALTER TABLE "UserDevices" ADD CONSTRAINT "CK_UserDevices_BiometricKey" CHECK ("UserDevices"."BiometricPublicKey" is null or "UserDevices"."BoundAt" is not null);