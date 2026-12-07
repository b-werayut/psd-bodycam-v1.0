import { describe, expect, it } from 'vitest';

import { th } from './locales/th';
import { translate, translateDynamicKey } from './translate';

describe('translate', () => {
  it('returns the Thai string', () => {
    expect(translate('th', 'common.loading')).toBe(th['common.loading']);
  });

  it('interpolates params', () => {
    const text = translate('en', 'common.pagination.pageOf', { page: 2, total: 5 });
    expect(text).toContain('2');
    expect(text).toContain('5');
  });

  it('falls back to the key for unknown keys', () => {
    expect(translateDynamicKey('th', 'no.such.key')).toBe('no.such.key');
  });

  it('keeps a placeholder whose param is missing', () => {
    expect(translate('en', 'common.pagination.pageOf', { page: 2 })).toBe('Page 2 of {total}');
  });
});
