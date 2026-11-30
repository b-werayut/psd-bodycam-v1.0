import type { EntraSyncResult } from './users.api';

export function upnByOid(result: EntraSyncResult): Map<string, string> {
  return new Map(
    result.entraUsers.map((user) => [user.id.trim().toLowerCase(), user.userPrincipalName]),
  );
}

export type EntraLinkState = 'unlinked' | 'notLoaded' | 'match' | 'mismatch' | 'notFound';

export type EntraLinkView = {
  state: EntraLinkState;
  oid: string | null;
  upn: string | null;
};

const norm = (value: string | null | undefined): string => (value ?? '').trim().toLowerCase();

export function entraLinkView(
  user: { email: string | null; azureObjectId: string | null },
  upnMap: Map<string, string> | null,
): EntraLinkView {
  const oid = user.azureObjectId?.trim() || null;
  if (!oid) return { state: 'unlinked', oid: null, upn: null };
  if (!upnMap) return { state: 'notLoaded', oid, upn: null };

  const upn = upnMap.get(norm(oid)) ?? null;
  if (!upn) return { state: 'notFound', oid, upn: null };
  return { state: norm(upn) === norm(user.email) ? 'match' : 'mismatch', oid, upn };
}
