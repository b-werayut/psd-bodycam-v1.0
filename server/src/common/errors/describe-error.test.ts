import { describe, expect, it } from 'vitest';
import { describeError, errorCodeOf, errorMessage, errorName } from './describe-error';

function withCause(message: string, cause: unknown): Error {
  return Object.assign(new Error(message), { cause });
}

function withCode(message: string, code: string): Error {
  return Object.assign(new Error(message), { code });
}

describe('errorName', () => {
  it('names an error and falls back for anything else', () => {
    expect(errorName(new TypeError('boom'))).toBe('TypeError');
    expect(errorName('boom')).toBe('error');
  });
});

describe('describeError', () => {
  it('returns the message of a plain error', () => {
    expect(describeError(new Error('boom'))).toBe('boom');
  });

  it('stringifies a value that is not an error', () => {
    expect(describeError('internal failure')).toBe('internal failure');
  });

  it('appends the database error wrapped by a failed query, with its code', () => {
    const failed = withCause(
      'Failed query: select 1\nparams: ',
      withCode('password authentication failed for user "bwc"', '28P01'),
    );

    expect(describeError(failed)).toBe(
      'Failed query: select 1\nparams: \ncaused by: [28P01] password authentication failed for user "bwc"',
    );
  });

  it('follows a chain of causes in order', () => {
    const chain = withCause('outer', withCause('middle', new Error('inner')));

    expect(describeError(chain)).toBe('outer\ncaused by: middle\ncaused by: inner');
  });

  it('lists the inner errors of an aggregate error that has no message', () => {
    const refused = Object.assign(
      new AggregateError([
        withCode('connect ECONNREFUSED ::1:5432', 'ECONNREFUSED'),
        withCode('connect ECONNREFUSED 127.0.0.1:5432', 'ECONNREFUSED'),
      ]),
      { code: 'ECONNREFUSED' },
    );

    expect(describeError(withCause('Failed query: select 1', refused))).toBe(
      'Failed query: select 1\ncaused by: [ECONNREFUSED] ' +
        '([ECONNREFUSED] connect ECONNREFUSED ::1:5432; [ECONNREFUSED] connect ECONNREFUSED 127.0.0.1:5432)',
    );
  });

  it('stops at a cause it has already seen', () => {
    const first = new Error('first');
    const second = withCause('second', first);
    Object.assign(first, { cause: second });

    expect(describeError(first)).toBe('first\ncaused by: second');
  });

  it('stops after a bounded number of causes', () => {
    let error: Error = new Error('level 0');
    for (let level = 1; level <= 20; level++) error = withCause(`level ${level}`, error);

    expect(describeError(error).split('\n')).toHaveLength(6);
  });
});

it('reads the message of an error and stringifies anything else', () => {
  expect(errorMessage(new Error('boom'))).toBe('boom');
  expect(errorMessage('connection lost')).toBe('connection lost');
  expect(errorMessage(undefined)).toBe('undefined');
});

it.each([[withCode('x', 'ENOENT'), 'ENOENT'], [withCode('x', ''), null], [{ code: 42 }, null], [new Error('x'), null], ['ENOENT', null]])(
  'reads the code of %s as %s',
  (error, code) => expect(errorCodeOf(error)).toBe(code),
);
