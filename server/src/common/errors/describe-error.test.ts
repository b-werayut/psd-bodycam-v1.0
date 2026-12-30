import { describe, expect, it } from 'vitest';
import { describeError, errorCodeOf, errorMessage, errorName, errorStack } from './describe-error';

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
      'Failed query: select 1\ncaused by: [28P01] password authentication failed for user "bwc"',
    );
  });

  it('leaves out the values sent with a failed query, wherever they stand in the chain', () => {
    const failed = withCause(
      'Failed query: insert into "Users" values ($1, $2)\nparams: someone@example.test,line one\nline two',
      withCode('duplicate key value violates unique constraint "UQ_Users_Email"', '23505'),
    );
    const described = describeError(withCause('Could not save', failed));

    expect(described).toBe(
      'Could not save\ncaused by: Failed query: insert into "Users" values ($1, $2)\n' +
        'caused by: [23505] duplicate key value violates unique constraint "UQ_Users_Email"',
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

describe('errorStack', () => {
  it('keeps the frames of a failed query without the values sent with it', () => {
    const failed = new Error('Failed query: select $1\nparams: someone@example.test,line one\nline two');
    const stack = errorStack(failed);

    expect(stack).toMatch(/^Error: Failed query: select \$1\n\s+at /);
    expect(stack).not.toContain('someone@example.test');
    expect(stack).not.toContain('line two');
  });

  it('returns the stack of any other error unchanged and nothing for a value without one', () => {
    const error = new Error('boom');
    expect(errorStack(error)).toBe(error.stack);
    expect(errorStack('boom')).toBeUndefined();
    expect(errorStack(Object.assign(new Error('boom'), { stack: undefined }))).toBeUndefined();
  });
});

it('reads the message of an error and stringifies anything else', () => {
  expect(errorMessage(new Error('boom'))).toBe('boom');
  expect(errorMessage('connection lost')).toBe('connection lost');
  expect(errorMessage(undefined)).toBe('undefined');
  expect(errorMessage(new Error('Failed query: select $1\nparams: someone@example.test'))).toBe('Failed query: select $1');
});

it.each([[withCode('x', 'ENOENT'), 'ENOENT'], [withCode('x', ''), null], [{ code: 42 }, null], [new Error('x'), null], ['ENOENT', null]])(
  'reads the code of %s as %s',
  (error, code) => expect(errorCodeOf(error)).toBe(code),
);
