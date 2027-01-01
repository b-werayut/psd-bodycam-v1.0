import { describe, expect, it } from 'vitest';

import { en } from './en';
import { th } from './th';

describe('locale parity', () => {
  it('has identical keys in th and en', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(th).sort());
  });

  it('has no empty values', () => {
    for (const dict of [th, en]) {
      for (const [key, value] of Object.entries(dict)) {
        expect(value.trim(), key).not.toBe('');
      }
    }
  });

  it('names the data source only in reference number labels', () => {
    const referenceLabels = ['users.form.employeeRef', 'users.form.employeeRefCleared', 'users.form.errorEmployeeRefLong', 'workOrders.bookingNo', 'workOrders.detail.field.bookingNo', 'workOrders.detail.field.bookingRef'];
    for (const dict of [th, en]) {
      const naming = Object.entries(dict).filter(([, value]) => /booking/i.test(value)).map(([key]) => key);
      expect(naming.sort()).toEqual(referenceLabels);
    }
  });

  it('describes the same minimum password length everywhere', () => {
    for (const dict of [th, en]) {
      for (const [key, value] of Object.entries(dict)) {
        expect(value, key).not.toMatch(/มากกว่า 10 ตัว|more than 10 char/i);
      }
    }
  });

  it('only uses known feature prefixes and no company or department keys', () => {
    const prefixes = /^(app|navigation|breadcrumb|header|language|theme|auth|permission|common|users|employees|settings|audit|tracking|map|liveWall|streaming|workOrders|talk|evidence|dashboard|alerts|devices|cameraGuide)\./;
    for (const key of Object.keys(th)) {
      expect(key).toMatch(prefixes);
      expect(key.toLowerCase()).not.toContain('compan');
      expect(key.toLowerCase()).not.toContain('department');
    }
  });
});
