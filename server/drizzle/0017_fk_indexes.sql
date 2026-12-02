CREATE INDEX "IX_Alerts_WorkOrder" ON "Alerts" USING btree ("WorkOrderId") WHERE "Alerts"."WorkOrderId" is not null;--> statement-breakpoint
CREATE INDEX "IX_Alerts_BookingJob" ON "Alerts" USING btree ("BookingJobId") WHERE "Alerts"."BookingJobId" is not null;--> statement-breakpoint
CREATE INDEX "IX_EvidenceExport_WorkOrder" ON "EvidenceExports" USING btree ("WorkOrderId") WHERE "EvidenceExports"."WorkOrderId" is not null;--> statement-breakpoint
CREATE INDEX "IX_Talk_StreamingSession" ON "TalkSessions" USING btree ("StreamingSessionId");--> statement-breakpoint
CREATE INDEX "IX_TS_PrevSession" ON "TrackingSessions" USING btree ("PrevSessionId") WHERE "TrackingSessions"."PrevSessionId" is not null;--> statement-breakpoint
CREATE INDEX "IX_WOEvents_BookingJob" ON "WorkOrderEvents" USING btree ("BookingJobId") WHERE "WorkOrderEvents"."BookingJobId" is not null;