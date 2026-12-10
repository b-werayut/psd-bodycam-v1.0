import { describe, expect, it, vi } from 'vitest';
import type { DssClient } from '../../common/dss/dss-client';
import { AppException } from '../../common/errors/app-exception';
import type { RedisLockService } from '../../common/lock/redis-lock.service';
import type { DrizzleDB } from '../../db/db.types';
import type { AlertWriterService } from '../alerts/alert-writer.service';
import { DeviceSyncService, DssInventoryError, type DeviceSyncResult } from './device-sync.service';

const RESULT: DeviceSyncResult = {
  created: 1,
  updated: 0,
  missing: 0,
  reappeared: 0,
  skipped: 0,
  vendorTotal: 1,
  complete: true,
  createdCodes: ['BC-1'],
  missingCodes: [],
  reappearedCodes: [],
  skippedItems: [],
};

function serviceWith(options: {
  available?: boolean;
  withLock?: RedisLockService['withLock'];
  listDevices?: DssClient['listDevices'];
}) {
  const lock = {
    isAvailable: () => options.available ?? true,
    withLock: options.withLock ?? (async (_key: string, _ttl: number, run: () => Promise<unknown>) => run()),
  } as unknown as RedisLockService;
  const dss = {
    listDevices: options.listDevices ?? vi.fn(),
    fetchReading: vi.fn(),
  } as unknown as DssClient;
  return new DeviceSyncService({} as DrizzleDB, dss, lock, {} as AlertWriterService);
}

async function errorOf(promise: Promise<unknown>): Promise<AppException> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(AppException);
  return error as AppException;
}

describe('DeviceSyncService.syncNow', () => {
  it('returns the sync result', async () => {
    const service = serviceWith({ withLock: (async () => RESULT) as RedisLockService['withLock'] });
    await expect(service.syncNow()).resolves.toEqual(RESULT);
  });

  it('answers 503 SERVICE_UNAVAILABLE when no lock can be taken', async () => {
    const withLock = vi.fn();
    const error = await errorOf(serviceWith({ available: false, withLock }).syncNow());
    expect(error.getStatus()).toBe(503);
    expect(error.code).toBe('SERVICE_UNAVAILABLE');
    expect(error.message).toBe('ระบบยังไม่พร้อม sync กล้อง ลองอีกครั้งภายหลัง');
    expect(withLock).not.toHaveBeenCalled();
  });

  it('answers 409 DEVICE_SYNC_BUSY while another sync holds the lock', async () => {
    const error = await errorOf(serviceWith({ withLock: (async () => null) as RedisLockService['withLock'] }).syncNow());
    expect(error.getStatus()).toBe(409);
    expect(error.code).toBe('DEVICE_SYNC_BUSY');
    expect(error.message).toBe('ระบบกำลัง sync กล้องอยู่ ลองอีกครั้งในอีกสักครู่');
  });

  it('answers 502 DEVICE_SYNC_FAILED when DSS cannot give the device list', async () => {
    const listDevices = vi.fn().mockRejectedValue(new Error('DSS replied 500'));
    const error = await errorOf(serviceWith({ listDevices }).syncNow());
    expect(error.getStatus()).toBe(502);
    expect(error.code).toBe('DEVICE_SYNC_FAILED');
    expect(error.message).toBe('ดึงรายการกล้องจาก DSS ไม่สำเร็จ ลองอีกครั้ง');
  });

  it('passes other errors through unchanged', async () => {
    const boom = new Error('database is down');
    const withLock = (async () => {
      throw boom;
    }) as RedisLockService['withLock'];
    await expect(serviceWith({ withLock }).syncNow()).rejects.toBe(boom);
  });
});

describe('DeviceSyncService.syncOnce', () => {
  it('wraps a DSS failure in DssInventoryError with the reason as its message', async () => {
    const listDevices = vi.fn().mockRejectedValue(new Error('DSS replied 500'));
    await expect(serviceWith({ listDevices }).syncOnce()).rejects.toEqual(new DssInventoryError('DSS replied 500'));
  });

  it('keeps a thrown non-Error value as the message', async () => {
    const listDevices = vi.fn().mockRejectedValue('socket closed');
    const error = await serviceWith({ listDevices }).syncOnce().then(
      () => null,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(DssInventoryError);
    expect((error as DssInventoryError).message).toBe('socket closed');
  });
});
