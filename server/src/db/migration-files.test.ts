import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const DRIZZLE_DIR = join(__dirname, '..', '..', 'drizzle');

it('every migration file has LF line endings, so its hash is the same on Windows and in the image', () => {
  const files = readdirSync(DRIZZLE_DIR).filter((name) => name.endsWith('.sql'));

  expect(files).not.toEqual([]);
  expect(files.filter((name) => readFileSync(join(DRIZZLE_DIR, name)).includes('\r'))).toEqual([]);
});
