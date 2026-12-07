export function shouldSignOutWeb(payload: unknown): boolean {
  return payload !== null && typeof payload === 'object' && 'scope' in payload && payload.scope === 'account';
}
