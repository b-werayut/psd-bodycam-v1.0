import { describe, expect, it } from 'vitest';
import { parseJson } from './json';

describe('parseJson', () => {
  it('returns the parsed value, including null', () => {
    expect(parseJson('{"code":1000}')).toEqual({ code: 1000 });
    expect(parseJson('null')).toBeNull();
  });

  it.each(['', '{ not json', '<html></html>'])('returns undefined for %j', (text) => {
    expect(parseJson(text)).toBeUndefined();
  });
});
