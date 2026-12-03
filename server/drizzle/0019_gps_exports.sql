CREATE TABLE "GpsExports" (
	"Id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "GpsExports_Id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"Status" smallint DEFAULT 1 NOT NULL,
	"Progress" smallint DEFAULT 0 NOT NULL,
	"DeviceIds" bigint[] NOT NULL,
	"FromDate" date NOT NULL,
	"ToDate" date NOT NULL,
	"StartAt" timestamp with time zone NOT NULL,
	"EndAt" timestamp with time zone NOT NULL,
	"RowCount" bigint,
	"FilePath" varchar(500),
	"FileName" varchar(200),
	"FileSizeBytes" bigint,
	"Checksum" varchar(64),
	"ErrorMessage" varchar(500),
	"RequestedBy" bigint NOT NULL,
	"RequestedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"StartedAt" timestamp with time zone,
	"CompletedAt" timestamp with time zone,
	"ExpiresAt" timestamp with time zone,
	"CreatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"UpdatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "CK_GpsExport_Range" CHECK ("GpsExports"."FromDate" <= "GpsExports"."ToDate"),
	CONSTRAINT "CK_GpsExport_Devices" CHECK (cardinality("GpsExports"."DeviceIds") between 1 and 30),
	CONSTRAINT "CK_GpsExport_Status" CHECK ("GpsExports"."Status" in (1, 2, 3, 4, 5))
);
--> statement-breakpoint
ALTER TABLE "GpsExports" ADD CONSTRAINT "GpsExports_RequestedBy_Users_Id_fk" FOREIGN KEY ("RequestedBy") REFERENCES "public"."Users"("Id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "IX_GpsExport_User" ON "GpsExports" USING btree ("RequestedBy","RequestedAt");--> statement-breakpoint
CREATE INDEX "IX_GpsExport_Status" ON "GpsExports" USING btree ("Status","ExpiresAt");
--> statement-breakpoint
INSERT INTO "Permissions" ("Code", "Resource", "Action") VALUES ('tracking:export', 'tracking', 'export')
ON CONFLICT ("Code") DO NOTHING;
--> statement-breakpoint
INSERT INTO "RolePermissions" ("RoleId", "PermissionId")
SELECT r."Id", p."Id" FROM "Roles" r JOIN "Permissions" p ON p."Code" = 'tracking:export'
WHERE r."Code" IN ('SUPER_ADMIN', 'ADMIN', 'OPERATOR')
ON CONFLICT DO NOTHING;
