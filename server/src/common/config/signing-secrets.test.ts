import { describe, expect, it } from 'vitest';
import { assertSigningSecrets } from './signing-secrets';

const production = { NODE_ENV: 'production', JWT_ACCESS_SECRET: 'x'.repeat(32) };

describe('assertSigningSecrets', () => {
  it('accepts real secrets in production', () => {
    expect(() => assertSigningSecrets(production)).not.toThrow();
    expect(() => assertSigningSecrets({ ...production, STREAM_URL_SECRET: 'y'.repeat(32) })).not.toThrow();
  });

  it.each([
    ['JWT_ACCESS_SECRET', 'CHANGE_ME_random_at_least_32_characters'],
    ['STREAM_URL_SECRET', 'change_me_random_secret'],
  ])('refuses the example value of %s in production without printing it', (name, value) => {
    const start = () => assertSigningSecrets({ ...production, [name]: value });
    expect(start).toThrow(name);
    expect(start).not.toThrow(value);
  });

  it('refuses a missing token secret in production', () => {
    expect(() => assertSigningSecrets({ NODE_ENV: 'production' })).toThrow('JWT_ACCESS_SECRET is not set');
  });

  it('leaves a development machine alone', () => {
    expect(() => assertSigningSecrets({ NODE_ENV: 'development', JWT_ACCESS_SECRET: 'CHANGE_ME' })).not.toThrow();
  });
});
