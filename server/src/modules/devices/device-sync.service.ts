import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, asc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { DSS_CLIENT, type DssClient, type VendorInventory } from '../../common/dss/dss-client';
import { AppException } from '../../common/errors/app-exception';
import { RedisLockService } from '../../common/lock/redis-lock.service';
import { DRIZZLE } from '../../db/db.constants';
import type { DrizzleDB, DrizzleTx } from '../../db/db.types';
import { Devices, DeviceState } from '../../db/schema';
import { ALERT_SEVERITY, ALERT_TYPE, vendorMissingDedupeKey } from '../alerts/alert-types';
import { AlertWriterService } from '../alerts/alert-writer.service';
import { planDeviceSync, type SyncSkipReason } from './device-sync.plan';
import { firstRow } from '../../common/validation/present';
import type { DeviceId } from '../../db/ids';
import { errorMessage } from '../../common/errors/describe-error';

export type DeviceSyncResult = {
  created: number;
  updated: number;
  missing: number;
  reappeared: number;
  skipped: number;
  vendorTotal: number;
  complete: boolean;
  createdCodes: string[];
  missingCodes: string[];
  reappearedCodes: string[];
  skippedItems: { vendorDeviceId: string; reason: SyncSkipReason }[];
};

export class DssInventoryError extends Error {}

const LOCK_KEY = 'device:sync';
const LOCK_TTL_SECONDS = 600;
const DEVICE_KIND_PRIMARY = 1;

@Injectable()
export class DeviceSyncService {
  private readonly logger = new Logger(DeviceSyncService.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    @Inject(DSS_CLIENT) private readonly dss: DssClient,
    private readonly lock: RedisLockService,
    private readonly alerts: AlertWriterService,
  ) {}

  syncOnce(): Promise<DeviceSyncResult | null> {
    return this.lock.withLock(LOCK_KEY, LOCK_TTL_SECONDS, () => this.run());
  }

  async syncNow(): Promise<DeviceSyncResult> {
    if (!this.lock.isAvailable()) {
      throw new AppException(503, 'SERVICE_UNAVAILABLE', 'ระบบยังไม่พร้อม sync กล้อง ลองอีกครั้งภายหลัง');
    }
    let result: DeviceSyncResult | null;
    try {
      result = await this.syncOnce();
    } catch (error) {
      if (error instanceof DssInventoryError) {
        throw new AppException(502, 'DEVICE_SYNC_FAILED', 'ดึงรายการกล้องจาก DSS ไม่สำเร็จ ลองอีกครั้ง');
      }
      throw error;
    }
    if (!result) throw new AppException(409, 'DEVICE_SYNC_BUSY', 'ระบบกำลัง sync กล้องอยู่ ลองอีกครั้งในอีกสักครู่');
    return result;
  }

  private async inventory(): Promise<VendorInventory> {
    try {
      return await this.dss.listDevices();
    } catch (error) {
      throw new DssInventoryError(errorMessage(error));
    }
  }

  private async run(): Promise<DeviceSyncResult> {
    const inventory = await this.inventory();

    const outcome = await this.db.transaction(async (tx) => {
      const local = await tx
        .select({
          id: Devices.Id,
          deviceCode: Devices.DeviceCode,
          vendorDeviceId: Devices.VendorDeviceId,
          name: Devices.Name,
          serialNo: Devices.SerialNo,
          model: Devices.Model,
          isDeleted: Devices.IsDeleted,
          vendorMissingSince: Devices.VendorMissingSince,
        })
        .from(Devices)
        .orderBy(asc(Devices.Id));
      const plan = planDeviceSync(inventory.devices, local);
      const complete = inventory.complete && !(inventory.devices.length === 0 && local.some((row) => !row.isDeleted));
      if (inventory.complete && !complete) {
        this.logger.warn('DSS returned an empty device list although the system has cameras, so no camera is marked missing this round');
      }

      for (const create of plan.creates) {
        const row = firstRow(await tx
          .insert(Devices)
          .values({
            DeviceCode: create.deviceCode,
            VendorDeviceId: create.vendorDeviceId,
            Name: create.name,
            SerialNo: create.serialNo,
            Model: create.model,
            Kind: DEVICE_KIND_PRIMARY,
            VendorSeenAt: sql`now()`,
          })
          .returning({ id: Devices.Id }));
        await tx.insert(DeviceState).values({ DeviceId: row.id });
      }
      const restoredCodes = await this.restoreMissingStates(tx);
      for (const update of plan.updates) {
        await tx
          .update(Devices)
          .set({ ...update.patch, UpdatedAt: sql`now()` })
          .where(eq(Devices.Id, update.id));
      }

      let reappeared: { id: DeviceId; deviceCode: string }[] = [];
      if (plan.seenIds.length > 0) {
        reappeared = await tx
          .update(Devices)
          .set({ VendorMissingSince: null })
          .where(and(inArray(Devices.Id, plan.seenIds), isNotNull(Devices.VendorMissingSince)))
          .returning({ id: Devices.Id, deviceCode: Devices.DeviceCode });
        await tx.update(Devices).set({ VendorSeenAt: sql`now()` }).where(inArray(Devices.Id, plan.seenIds));
      }

      let newlyMissing: { id: DeviceId; deviceCode: string }[] = [];
      if (complete && plan.missingAtVendor.length > 0) {
        newlyMissing = await tx
          .update(Devices)
          .set({ VendorMissingSince: sql`now()` })
          .where(
            and(
              inArray(
                Devices.Id,
                plan.missingAtVendor.map((m) => m.id),
              ),
              isNull(Devices.VendorMissingSince),
            ),
          )
          .returning({ id: Devices.Id, deviceCode: Devices.DeviceCode });
      }
      return { plan, reappeared, newlyMissing, complete, restoredCodes };
    });

    await this.reconcileAlerts();

    const { plan, restoredCodes } = outcome;
    if (restoredCodes.length > 0) {
      this.logger.warn(`DeviceSync restored the missing DeviceState row of ${restoredCodes.length} camera(s): ${restoredCodes.join(', ')}`);
    }
    if (plan.skips.length > 0) {
      const sample = plan.skips.slice(0, 5).map((s) => `${s.vendorDeviceId}: ${s.message}`);
      this.logger.warn(`DeviceSync skipped ${plan.skips.length} item(s): ${sample.join('; ')}`);
    }
    const counts = {
      created: plan.creates.length,
      updated: plan.updates.length,
      missing: outcome.newlyMissing.length,
      reappeared: outcome.reappeared.length,
      skipped: plan.skips.length,
      vendorTotal: inventory.devices.length,
      complete: outcome.complete,
    };
    this.logger.log(`DeviceSync: ${JSON.stringify(counts)}`);
    return {
      ...counts,
      createdCodes: plan.creates.map((create) => create.deviceCode),
      missingCodes: outcome.newlyMissing.map((device) => device.deviceCode),
      reappearedCodes: outcome.reappeared.map((device) => device.deviceCode),
      skippedItems: plan.skips.map(({ vendorDeviceId, reason }) => ({ vendorDeviceId, reason })),
    };
  }

  private async restoreMissingStates(tx: DrizzleTx): Promise<string[]> {
    const stateless = await tx
      .select({ id: Devices.Id, deviceCode: Devices.DeviceCode })
      .from(Devices)
      .leftJoin(DeviceState, eq(DeviceState.DeviceId, Devices.Id))
      .where(and(eq(Devices.IsDeleted, false), isNull(DeviceState.DeviceId)))
      .orderBy(asc(Devices.Id));
    if (stateless.length === 0) return [];
    await tx.insert(DeviceState).values(stateless.map((device) => ({ DeviceId: device.id }))).onConflictDoNothing();
    return stateless.map((device) => device.deviceCode);
  }

  private async reconcileAlerts(): Promise<void> {
    const missing = await this.db.execute<{ id: string; code: string }>(sql`
      select d."Id"::text as id, d."DeviceCode" as code from "Devices" d
      where d."IsDeleted" = false and d."VendorMissingSince" is not null
        and not exists (
          select 1 from "Alerts" a
          where a."DeviceId" = d."Id" and a."AlertType" = ${ALERT_TYPE.DEVICE_VENDOR_MISSING}
            and a."OccurredAt" >= d."VendorMissingSince")
      order by d."Id"`);
    for (const device of missing) {
      try {
        await this.alerts.raise({
          alertType: ALERT_TYPE.DEVICE_VENDOR_MISSING,
          severity: ALERT_SEVERITY.WARNING,
          deviceId: BigInt(device.id),
          title: `กล้อง ${device.code} หายจากรายการอุปกรณ์ของ DSS`,
          message: 'ตรวจรอบล่าสุดไม่พบกล้องนี้ในรายการอุปกรณ์ ระบบไม่ลบกล้อง ให้ตรวจที่ DSS',
          dedupeKey: vendorMissingDedupeKey(device.id),
        });
      } catch (error) {
        this.logger.error(`Failed to write the missing-camera alert for ${device.code}, retrying next round: ${String(error)}`);
      }
    }

    const back = await this.db.execute<{ key: string }>(sql`
      select a."DedupeKey" as key from "Alerts" a join "Devices" d on d."Id" = a."DeviceId"
      where a."AlertType" = ${ALERT_TYPE.DEVICE_VENDOR_MISSING} and a."Status" in (1, 2)
        and (d."VendorMissingSince" is null or d."IsDeleted" = true)
      order by a."Id"`);
    for (const alert of back) await this.alerts.resolve(alert.key);
  }
}
