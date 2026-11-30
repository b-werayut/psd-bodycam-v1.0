CREATE TABLE "TrackingSessions" (
	"Id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "TrackingSessions_Id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"DeviceId" bigint NOT NULL,
	"TeamId" bigint,
	"WorkOrderId" bigint,
	"StartedAt" timestamp with time zone NOT NULL,
	"EndedAt" timestamp with time zone,
	"StartInferred" smallint DEFAULT 1 NOT NULL,
	"EndReason" smallint,
	"MatchState" smallint DEFAULT 2 NOT NULL,
	"Classification" smallint,
	"ClassifiedAt" timestamp with time zone,
	"PrevSessionId" bigint,
	"RecordedSeconds" integer,
	"RecordingIndexedAt" timestamp with time zone,
	"CreatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"UpdatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "CK_TS_Window" CHECK ("TrackingSessions"."EndedAt" is null or "TrackingSessions"."EndedAt" > "TrackingSessions"."StartedAt"),
	CONSTRAINT "CK_TS_Attached" CHECK (("TrackingSessions"."MatchState" = 1 and "TrackingSessions"."WorkOrderId" is not null) or ("TrackingSessions"."MatchState" <> 1 and "TrackingSessions"."WorkOrderId" is null))
);
--> statement-breakpoint
ALTER TABLE "DeviceState" ADD COLUMN "ObservationGapFrom" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "DeviceState" ADD COLUMN "ObservationGapUntil" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "TrackingSessions" ADD CONSTRAINT "TrackingSessions_DeviceId_Devices_Id_fk" FOREIGN KEY ("DeviceId") REFERENCES "public"."Devices"("Id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TrackingSessions" ADD CONSTRAINT "TrackingSessions_TeamId_Teams_Id_fk" FOREIGN KEY ("TeamId") REFERENCES "public"."Teams"("Id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TrackingSessions" ADD CONSTRAINT "TrackingSessions_WorkOrderId_WorkOrders_Id_fk" FOREIGN KEY ("WorkOrderId") REFERENCES "public"."WorkOrders"("Id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TrackingSessions" ADD CONSTRAINT "TrackingSessions_PrevSessionId_TrackingSessions_Id_fk" FOREIGN KEY ("PrevSessionId") REFERENCES "public"."TrackingSessions"("Id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "UQ_TS_OpenPerDevice" ON "TrackingSessions" USING btree ("DeviceId") WHERE "TrackingSessions"."EndedAt" is null;--> statement-breakpoint
CREATE INDEX "IX_TS_WorkOrder" ON "TrackingSessions" USING btree ("WorkOrderId");--> statement-breakpoint
CREATE INDEX "IX_TS_Device" ON "TrackingSessions" USING btree ("DeviceId","StartedAt" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "IX_TS_Team" ON "TrackingSessions" USING btree ("TeamId","StartedAt" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "IX_TS_Unresolved" ON "TrackingSessions" USING btree ("StartedAt") WHERE "TrackingSessions"."MatchState" in (2, 3);
--> statement-breakpoint
ALTER TABLE "TrackingSessions" ADD CONSTRAINT "EX_TS_NoOverlap" EXCLUDE USING gist ("DeviceId" WITH =, tstzrange("StartedAt", "EndedAt", '[)') WITH &&);
--> statement-breakpoint
INSERT INTO "Settings" ("SettingKey", "SettingValue", "ValueType", "Category", "Description") VALUES
  ('camera.activation-debounce-minutes', '15', 2, 'session', 'เวลาที่กล้องต้องออนไลน์ต่อเนื่องก่อนนับว่าเริ่มใช้งาน (นาที)'),
  ('session.merge-gap-minutes', '15', 2, 'session', 'ช่วงห่างสูงสุดที่ถือว่าเป็นการใช้งานต่อเนื่องเดิม (นาที)'),
  ('session.unknown-max-minutes', '30', 2, 'session', 'เวลาสูงสุดที่ยังนับว่าใช้งานอยู่เมื่อสถานะกล้องไม่ทราบ (นาที)'),
  ('session.max-segment-hours', '12', 2, 'session', 'ความยาวสูงสุดของช่วงการใช้งานหนึ่งช่วงก่อนแยกช่วงใหม่ (ชั่วโมง)')
ON CONFLICT ("SettingKey") DO NOTHING;
