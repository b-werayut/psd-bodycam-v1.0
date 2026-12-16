export function shouldSignOutWeb(payload: unknown): boolean {
  return payload !== null && typeof payload === 'object' && 'scope' in payload && payload.scope === 'account';
}

export function revokedNoticeKey(payload: unknown): 'auth.passwordChanged' | 'auth.passwordSetup' | 'auth.sessionRevoked' {
  const code = payload !== null && typeof payload === 'object' && 'code' in payload ? payload.code : null;
  if (code === 'password-changed') return 'auth.passwordChanged';
  if (code === 'password-setup') return 'auth.passwordSetup';
  return 'auth.sessionRevoked';
}

export function isNeutralNotice(key: string): boolean {
  return key === 'auth.passwordChanged' || key === 'auth.passwordSetup';
}
