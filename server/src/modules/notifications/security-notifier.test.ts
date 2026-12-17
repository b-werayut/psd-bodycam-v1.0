import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SecurityNotifier, securityNoticeMessage } from './security-notifier';

describe('securityNoticeMessage', () => {
  it.each([
    ['device-bound', 'มีการผูกเครื่องใหม่กับบัญชีของคุณ'],
    ['pin-changed', 'มีการเปลี่ยน PIN'],
    ['pin-reset', 'มีการตั้ง PIN ใหม่'],
    ['password-reset', 'มีการตั้งรหัสผ่านใหม่'],
  ] as const)('%s tells what happened and what to do', (event, what) => {
    expect(securityNoticeMessage(event).body).toBe(`${what} ถ้าไม่ใช่คุณ กดยกเลิกเครื่องนั้นทันที`);
  });

  it('has the same title for every event', () => {
    expect(securityNoticeMessage('pin-reset').title).toBe(securityNoticeMessage('device-bound').title);
  });
});

function recordingGateway() {
  const emits: [string, string, unknown][] = [];
  const gateway = { bus: { to: (room: string) => ({ emit: (event: string, payload: unknown) => emits.push([room, event, payload]) }) } };
  return { gateway, emits };
}

describe('SecurityNotifier.publish', () => {
  const notice = { id: 5n, userId: 7n, event: 'pin-reset' as const };

  afterEach(() => vi.restoreAllMocks());

  it('queues the push and tells the user room', async () => {
    const add = vi.fn().mockResolvedValue(undefined);
    const recorded = recordingGateway();
    await new SecurityNotifier({ add } as never, recorded.gateway as never).publish([notice]);
    expect(add).toHaveBeenCalledWith('notification-push', { notificationId: '5' }, { jobId: expect.any(String) });
    expect(recorded.emits).toEqual([
      ['users', 'users:changed', {}],
      ['user:7', 'notification:new', { notificationId: '5', type: 'security-notice', event: 'pin-reset' }],
    ]);
  });

  it('works without a queue or a realtime gateway', async () => {
    await expect(new SecurityNotifier(null, null).publish([notice])).resolves.toBeUndefined();
  });

  it('does not invalidate user statuses when there are no committed security notices', async () => {
    const recorded = recordingGateway();
    const add = vi.fn();

    await new SecurityNotifier({ add } as never, recorded.gateway as never).publish([]);

    expect(recorded.emits).toEqual([]);
    expect(add).not.toHaveBeenCalled();
  });

  it('logs a failed queue or realtime push and carries on', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const add = vi.fn().mockRejectedValue(new Error('redis down'));
    const gateway = {
      bus: {
        to: () => {
          throw new Error('socket down');
        },
      },
    };
    await new SecurityNotifier({ add } as never, gateway as never).publish([notice, { ...notice, id: 6n }]);
    expect(warn.mock.calls.map(([message]) => message)).toEqual([
      'Failed to push users:changed: socket down',
      'Failed to queue push for notification 5, the sweep will send it: redis down',
      'Failed to push notification:new for notification 5: socket down',
      'Failed to queue push for notification 6, the sweep will send it: redis down',
      'Failed to push notification:new for notification 6: socket down',
    ]);
  });
});
