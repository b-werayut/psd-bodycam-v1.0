import { expect, it } from 'vitest';
import { uniqueViolationOf } from './pg-error';

const violation = { code: '23505', constraint_name: 'UQ_Users_Username' };

it('reads a unique violation from the driver error itself or from its cause', () => {
  expect(uniqueViolationOf(violation)).toEqual({ constraint: 'UQ_Users_Username' });
  expect(uniqueViolationOf(Object.assign(new Error('Failed query'), { cause: violation }))).toEqual({ constraint: 'UQ_Users_Username' });
});

it('keeps a violation whose constraint is not named', () => {
  expect(uniqueViolationOf({ code: '23505' })).toEqual({ constraint: null });
});

it.each([[{ code: '23503' }], [new Error('boom')], ['23505'], [null], [undefined]])('ignores %s', (error) => {
  expect(uniqueViolationOf(error)).toBeNull();
});
