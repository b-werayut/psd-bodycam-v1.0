import { describe, expect, it } from 'vitest';
import { notificationTypeName, parseNotificationData } from './notification-types';

describe('parseNotificationData', () => {
  it.each([null, [], 'WO-1'])('ignores data that is not an object (%j)', (raw) => {
    expect(parseNotificationData(raw)).toEqual({});
  });

  it('reads a work-order ID stored as a JSON number', () => {
    expect(parseNotificationData({ workOrderId: 42 })).toEqual({ workOrderId: '42' });
  });

  it.each([0, 1.5, 2 ** 53, '0', true])('drops an unusable work-order ID (%j)', (workOrderId) => {
    expect(parseNotificationData({ workOrderId })).toEqual({});
  });
});

it.each([[1, 'team-job-created'], [2, 'security-notice'], [9, 'team-job-created']])('names type %s as %s', (type, name) => {
  expect(notificationTypeName(type)).toBe(name);
});
