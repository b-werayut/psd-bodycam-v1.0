import { describe, expect, it } from 'vitest';

import {
  BULK_MAX,
  bulkCreatable,
  bulkPayload,
  bulkSkipKey,
  bulkSummary,
  canSubmitBulk,
  planBulkCreate,
} from './entraBulk';
import type { EntraDirectoryRow } from './entraSync';

const row = (patch: Partial<EntraDirectoryRow> = {}): EntraDirectoryRow => ({
  id: 'oid-1',
  userPrincipalName: 'somchai@psd.co.th',
  displayName: 'สมชาย ทดสอบ',
  mail: null,
  mobilePhone: null,
  accountEnabled: true,
  userType: 'Member',
  status: 'missing',
  keptLocalFields: [],
  linkTo: null,
  conflictReason: null,
  ...patch,
});

describe('planBulkCreate', () => {
  it('เติมค่าจาก Entra ให้ทุกแถว และไม่เดาบทบาท', () => {
    const [candidate] = planBulkCreate([row()]);

    expect(candidate.values.username).toBe('somchai');
    expect(candidate.values.firstName).toBe('สมชาย');
    expect(candidate.values.lastName).toBe('ทดสอบ');
    expect(candidate.values.email).toBe('somchai@psd.co.th');
    expect(candidate.values.azureObjectId).toBe('oid-1');
    expect(candidate.values.roleCode).toBe('');
    expect(candidate.skip).toBeUndefined();
  });

  it('ข้ามแถวที่มีบัญชีในระบบแล้ว', () => {
    const [candidate] = planBulkCreate([row({ status: 'linked' })]);

    expect(candidate.skip).toBe('notMissing');
  });

  it('ข้ามแถวที่ตั้งชื่อผู้ใช้จากข้อมูล Entra ไม่ได้', () => {
    const [candidate] = planBulkCreate([row({ userPrincipalName: 'ก@psd.co.th' })]);

    expect(candidate.skip).toBe('usernameEmpty');
  });

  it('ชื่อผู้ใช้ซ้ำกันในกลุ่ม = ข้ามตัวที่มาทีหลัง (ตัวแรกยังสร้าง)', () => {
    const plan = planBulkCreate([
      row({ id: 'oid-a', userPrincipalName: 'somchai@psd.co.th' }),
      row({ id: 'oid-b', userPrincipalName: 'somchai@psdroadsolutions.com' }),
    ]);

    expect(plan[0].skip).toBeUndefined();
    expect(plan[1].skip).toBe('duplicateUsername');
    expect(bulkCreatable(plan)).toHaveLength(1);
  });

  it('ทุกเหตุผลของการข้ามมีข้อความแปล', () => {
    for (const reason of ['notMissing', 'usernameEmpty', 'duplicateUsername'] as const) {
      expect(bulkSkipKey(reason)).toBe(`users.entraSync.bulk.skip.${reason}`);
    }
  });
});

describe('bulkPayload', () => {
  it('บทบาทมาจากกลุ่ม ส่วนที่เหลือมาจาก Entra และไม่มีรหัสผ่าน', () => {
    const [candidate] = planBulkCreate([row({ employeeId: ' EMP-1 ' })]);
    const payload = bulkPayload(candidate, { roleCode: 'OPERATOR' });

    expect(payload).toEqual({
      username: 'somchai',
      firstName: 'สมชาย', lastName: 'ทดสอบ',
      email: 'somchai@psd.co.th',
      roleCode: 'OPERATOR',
      azureObjectId: 'oid-1',
      employeeCode: 'EMP-1',
    });
    expect('password' in payload).toBe(false);
  });
});

describe('canSubmitBulk / bulkSummary', () => {
  it('ยังไม่เลือกบทบาท = กดยืนยันไม่ได้', () => {
    const plan = planBulkCreate([row({ employeeId: 'EMP-1' })]);

    expect(canSubmitBulk(plan, { roleCode: '' })).toBe(false);
    expect(canSubmitBulk(plan, { roleCode: 'OPERATOR' })).toBe(true);
  });

  it('requires employee codes for every selected account', () => {
    const plan = planBulkCreate([row({ employeeId: ' ' })]);
    expect(canSubmitBulk(plan, { roleCode: 'OPERATOR' })).toBe(false);
    plan[0].values.employeeCode = 'EMP-1';
    expect(canSubmitBulk(plan, { roleCode: 'OPERATOR' })).toBe(true);
    plan[0].values.employeeCode = 'x'.repeat(33);
    expect(canSubmitBulk(plan, { roleCode: 'OPERATOR' })).toBe(false);
  });

  it('requires a phone for every account only when the chosen role is a team leader', () => {
    const plan = planBulkCreate([
      row({ employeeId: 'EMP-1', mobilePhone: '0812345678' }),
      row({ id: 'oid-2', userPrincipalName: 'somsri@psd.co.th', employeeId: 'EMP-2' }),
    ]);
    expect(canSubmitBulk(plan, { roleCode: 'OPERATOR' })).toBe(true);
    expect(canSubmitBulk(plan, { roleCode: 'TEAM_LEADER' })).toBe(false);
    plan[1].values.phone = '0898765432';
    expect(canSubmitBulk(plan, { roleCode: 'TEAM_LEADER' })).toBe(true);
  });

  it('ไม่มีแถวที่สร้างได้ = กดยืนยันไม่ได้ (กดแล้วไม่เกิดอะไรดูเหมือนพัง)', () => {
    const plan = planBulkCreate([row({ status: 'linked' })]);

    expect(canSubmitBulk(plan, { roleCode: 'OPERATOR' })).toBe(false);
  });

  it('เกินเพดานต่อครั้ง = กดยืนยันไม่ได้', () => {
    const plan = planBulkCreate(
      Array.from({ length: BULK_MAX + 1 }, (_, index) =>
        row({ id: `oid-${index}`, userPrincipalName: `user${index}@psd.co.th` }),
      ),
    );

    expect(canSubmitBulk(plan, { roleCode: 'OPERATOR' })).toBe(false);
  });

  it('สรุปแยกสำเร็จ/ไม่สำเร็จ', () => {
    expect(
      bulkSummary([
        { oid: 'a', upn: 'a@psd.co.th', username: 'a', ok: true },
        { oid: 'b', upn: 'b@psd.co.th', username: 'b', ok: false, error: 'ชื่อผู้ใช้นี้ถูกใช้แล้ว' },
      ]),
    ).toEqual({ created: 1, failed: 1 });
  });

  it('เพดานต่อครั้งเท่ากับหนึ่งหน้าของตาราง', () => {
    expect(BULK_MAX).toBe(50);
  });
});
