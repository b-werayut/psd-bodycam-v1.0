import type { StatusTone } from '@/components/command-center';

export type DeviceDisplayState = 'online' | 'offline' | 'unknown';

export function deviceStateTone(state: DeviceDisplayState): StatusTone {
  if (state === 'online') return 'success';
  if (state === 'offline') return 'destructive';
  return 'neutral';
}
