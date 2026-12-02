import { describe, expect, it } from 'vitest';
import { teamJobMessage } from './team-job-message';

describe('teamJobMessage', () => {
  it('with planned start', () => {
    expect(
      teamJobMessage({ workOrderNo: 'WO-202612-00001', title: 'ติดตั้ง ลูกค้า A', plannedStartAt: new Date('2026-12-03T02:30:00Z') }),
    ).toEqual({ title: 'ใบงานใหม่ของทีม', body: 'WO-202612-00001 · ติดตั้ง ลูกค้า A · เริ่ม 03/12/2026 09:30' });
  });

  it('planned start after Bangkok midnight rolls the date', () => {
    expect(teamJobMessage({ workOrderNo: 'WO-1', title: 'งาน', plannedStartAt: new Date('2026-12-31T17:05:00Z') }).body).toBe(
      'WO-1 · งาน · เริ่ม 01/01/2027 00:05',
    );
  });

  it('without planned start', () => {
    expect(teamJobMessage({ workOrderNo: 'WO-202612-00002', title: 'งานซ่อม', plannedStartAt: null }).body).toBe(
      'WO-202612-00002 · งานซ่อม',
    );
  });

  it('long title is cut to 500', () => {
    const body = teamJobMessage({ workOrderNo: 'WO-1', title: 'ก'.repeat(600), plannedStartAt: null }).body;
    expect(body).toHaveLength(500);
    expect(body.startsWith('WO-1 · ก')).toBe(true);
  });
});
