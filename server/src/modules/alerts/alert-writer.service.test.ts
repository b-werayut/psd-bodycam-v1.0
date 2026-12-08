import { describe, expect, it, vi } from 'vitest';
import { AlertWriterService } from './alert-writer.service';

describe('AlertWriterService.raise', () => {
  it('raises an alert that is not about a camera without a device on the row or in the push', async () => {
    const occurredAt = new Date('2026-12-08T03:00:00Z');
    const values = vi.fn();
    const insert = () => ({
      values: (row: unknown) => {
        values(row);
        return { onConflictDoNothing: () => ({ returning: async () => [{ id: 21n, occurredAt }] }) };
      },
    });
    const publish = vi.fn().mockResolvedValue(undefined);
    const [db, publisher] = [{ insert }, { publish }] as unknown as ConstructorParameters<typeof AlertWriterService>;

    const id = await new AlertWriterService(db, publisher).raise({
      alertType: 13,
      severity: 2,
      title: 'ระบบกล้อง',
      message: 'ตรวจที่ DSS',
      dedupeKey: '13:system',
    });

    expect(id).toBe(21n);
    expect(values).toHaveBeenCalledWith(expect.objectContaining({ DeviceId: null, Data: null }));
    expect(publish).toHaveBeenCalledWith(13, 'alert:new', {
      alertId: '21',
      alertType: 13,
      severity: 2,
      title: 'ระบบกล้อง',
      message: 'ตรวจที่ DSS',
      deviceId: null,
      occurredAt: occurredAt.toISOString(),
    });
  });
});
