import type { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { removeFileLogged } from './export-job-files';

const rm = vi.hoisted(() => vi.fn());

vi.mock('node:fs/promises', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:fs/promises')>()),
  rm,
}));

afterEach(() => {
  rm.mockReset();
});

describe('removeFileLogged', () => {
  it('reports true once the file is gone', async () => {
    rm.mockResolvedValue(undefined);
    const logger = { warn: vi.fn() } as unknown as Logger;

    await expect(removeFileLogged('/storage/evidence/a.mp4', logger, 'file of evidence export 1')).resolves.toBe(true);
    expect(rm).toHaveBeenCalledWith('/storage/evidence/a.mp4', { force: true });
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it.each([
    ['a filesystem error code', Object.assign(new Error('resource busy'), { code: 'EBUSY' }), 'EBUSY'],
    ['the error name when there is no code', new TypeError('bad path'), 'TypeError'],
    ['a generic label for a thrown string', 'disk gone', 'error'],
    ['a generic label for a thrown null', null, 'error'],
  ])('logs %s and reports false', async (_case, failure, label) => {
    rm.mockRejectedValue(failure);
    const logger = { warn: vi.fn() } as unknown as Logger;

    await expect(removeFileLogged('/storage/evidence/a.mp4', logger, 'file of evidence export 1')).resolves.toBe(false);
    expect(logger.warn).toHaveBeenCalledWith(`Could not delete file of evidence export 1: ${label}`);
  });
});
