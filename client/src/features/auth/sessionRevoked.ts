export function shouldSignOutWeb(payload: unknown): boolean {
  return payload !== null && typeof payload === 'object' && 'scope' in payload && payload.scope === 'account';
}

export function revokedNoticeKey(payload: unknown): 'auth.passwordChanged' | 'auth.sessionRevoked' {
  const changed = payload !== null && typeof payload === 'object' && 'code' in payload && payload.code === 'password-changed';
  return changed ? 'auth.passwordChanged' : 'auth.sessionRevoked';
}
