import type { TranslationKey } from '@/i18n/locales/th';
import type { DeviceSyncResult } from './devices.api';

const CHANGE_KEYS = [
  ['created', 'devices.sync.created'],
  ['updated', 'devices.sync.updated'],
  ['missing', 'devices.sync.missing'],
  ['reappeared', 'devices.sync.reappeared'],
  ['skipped', 'devices.sync.skipped'],
] as const satisfies ReadonlyArray<readonly [keyof DeviceSyncResult, TranslationKey]>;

export type SyncSummaryPart = { key: TranslationKey; n: number };

export function syncChanges(result: DeviceSyncResult): SyncSummaryPart[] {
  return CHANGE_KEYS.filter(([field]) => result[field] > 0).map(([field, key]) => ({ key, n: result[field] }));
}

export function syncSummary(result: DeviceSyncResult): SyncSummaryPart[] {
  const changes = syncChanges(result);
  const parts = changes.length > 0 ? changes : [{ key: 'devices.sync.noChanges' as const, n: 0 }];
  return result.complete ? parts : [...parts, { key: 'devices.sync.incomplete', n: 0 }];
}

export function syncTone(result: DeviceSyncResult): 'success' | 'warning' {
  return result.missing > 0 || !result.complete ? 'warning' : 'success';
}

export function shouldToastAutoSync(result: DeviceSyncResult): boolean {
  return result.created + result.missing + result.reappeared > 0 || !result.complete;
}
