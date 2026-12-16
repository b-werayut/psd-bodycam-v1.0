export type MobileAccessState = 'pending' | 'active' | 'unbound';

export function mobileAccessState(input: {
  hasPassword: boolean;
  hasAzure: boolean;
  boundDeviceCount: number;
}): MobileAccessState {
  if (input.boundDeviceCount > 0) return 'active';
  return input.hasPassword || input.hasAzure ? 'unbound' : 'pending';
}
