import type { Translate } from '@/i18n/LanguageProvider';
import type { TranslationKey } from '@/i18n/locales/th';
import type { UserDeviceRow } from './userDevices.api';

const PLATFORM_KEY: Record<number, TranslationKey> = {
  1: 'users.devices.platform.android',
  2: 'users.devices.platform.ios',
};

export function platformKey(platform: number): TranslationKey {
  return PLATFORM_KEY[platform] ?? 'users.devices.platform.unknown';
}

export function deviceDisplayName(device: UserDeviceRow, t: Translate): string {
  return device.deviceName?.trim() || t(platformKey(device.platform));
}
