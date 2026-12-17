import { describe, expect, it } from 'vitest';

import { translate } from '@/i18n/translate';
import type { TranslationKey } from '@/i18n/locales/th';
import { deviceDisplayName, platformKey } from './userDevices';
import type { UserDeviceRow } from './userDevices.api';

const t = (key: TranslationKey) => translate('th', key);

const device = (deviceName: string | null, platform = 1): UserDeviceRow => ({
  id: '7',
  installationId: 'install-7',
  platform,
  deviceName,
  pushEnabled: true,
  isRevoked: false,
  lastSeenAt: null,
  createdAt: '2026-12-17T01:00:00.000Z',
  boundAt: '2026-12-17T01:00:00.000Z',
  pinLocked: false,
});

describe('platformKey', () => {
  it('names Android, iOS and anything else as unknown', () => {
    expect(platformKey(1)).toBe('users.devices.platform.android');
    expect(platformKey(2)).toBe('users.devices.platform.ios');
    expect(platformKey(9)).toBe('users.devices.platform.unknown');
  });
});

describe('deviceDisplayName', () => {
  it('uses the trimmed device name', () => {
    expect(deviceDisplayName(device('  Pixel 8  '), t)).toBe('Pixel 8');
  });

  it('falls back to the platform name when the name is blank or missing', () => {
    expect(deviceDisplayName(device('   ', 2), t)).toBe(t('users.devices.platform.ios'));
    expect(deviceDisplayName(device(null, 1), t)).toBe(t('users.devices.platform.android'));
  });
});
