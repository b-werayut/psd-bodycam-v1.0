CREATE TABLE "Notifications" (
	"Id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "Notifications_Id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"UserId" bigint NOT NULL,
	"NotificationType" smallint NOT NULL,
	"Title" varchar(200) NOT NULL,
	"Body" varchar(500) NOT NULL,
	"Data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"PushStatus" smallint DEFAULT 1 NOT NULL,
	"PushAttempts" smallint DEFAULT 0 NOT NULL,
	"SentAt" timestamp with time zone,
	"ReadAt" timestamp with time zone,
	"CreatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "CK_Notif_PushStatus" CHECK ("Notifications"."PushStatus" in (1, 2, 3, 4))
);
--> statement-breakpoint
ALTER TABLE "Notifications" ADD CONSTRAINT "Notifications_UserId_Users_Id_fk" FOREIGN KEY ("UserId") REFERENCES "public"."Users"("Id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "IX_Notif_Unread" ON "Notifications" USING btree ("UserId") WHERE "Notifications"."ReadAt" is null;--> statement-breakpoint
CREATE INDEX "IX_Notif_User_Created" ON "Notifications" USING btree ("UserId","CreatedAt" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "IX_Notif_PushPending" ON "Notifications" USING btree ("CreatedAt") WHERE "Notifications"."PushStatus" = 1;--> statement-breakpoint
CREATE UNIQUE INDEX "UQ_Notif_TeamJob" ON "Notifications" USING btree ("UserId",("Data"->>'workOrderId')) WHERE "Notifications"."NotificationType" = 1;--> statement-breakpoint
CREATE INDEX "IX_WO_LeaderUser" ON "WorkOrders" USING btree ("LeaderUserId") WHERE "WorkOrders"."LeaderUserId" is not null;--> statement-breakpoint
INSERT INTO "RolePermissions" ("RoleId", "PermissionId")
SELECT r."Id", p."Id"
FROM "Roles" r
JOIN "Permissions" p ON p."Code" IN ('work-orders:read', 'booking:read', 'devices:read', 'streaming:view-live', 'notifications:read')
WHERE r."Code" = 'TEAM_LEADER'
ON CONFLICT DO NOTHING;
