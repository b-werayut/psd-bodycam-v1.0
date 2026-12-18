ALTER TABLE "RefreshTokens" ADD COLUMN "SsoVersion" integer DEFAULT 0;--> statement-breakpoint
ALTER TABLE "Users" ADD COLUMN "SsoEnabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "Users" ADD COLUMN "SsoVersion" integer DEFAULT 1 NOT NULL;