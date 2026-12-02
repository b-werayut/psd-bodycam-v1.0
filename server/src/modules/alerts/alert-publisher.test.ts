import { describe, expect, it } from 'vitest';
import { alertRooms } from './alert-publisher.service';

describe('alertRooms', () => {
  it('sends admin alerts to each super admin user room', () => {
    expect(alertRooms('admin', [1n, '2'])).toEqual(['user:1', 'user:2']);
  });

  it('sends admin alerts nowhere without super admins', () => {
    expect(alertRooms('admin', [])).toEqual([]);
  });

  it('sends operator alerts to the alerts room', () => {
    expect(alertRooms('operator', [1n])).toEqual(['alerts']);
  });
});
