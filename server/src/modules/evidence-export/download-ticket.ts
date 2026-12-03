import { openUrl, sealUrl } from '../streaming/url-seal';

export const DOWNLOAD_TICKET_TTL_MS = 60_000;

export type DownloadKind = 'evidence-export' | 'gps-export';

type TicketPayload = { k: DownloadKind; e: string; u: string; f: string; x: number };

export function sealDownloadTicket(
  payload: { kind: DownloadKind; exportId: bigint; userId: bigint; fileName: string },
  key: Buffer,
  now: Date = new Date(),
): string {
  const body: TicketPayload = {
    k: payload.kind,
    e: payload.exportId.toString(),
    u: payload.userId.toString(),
    f: payload.fileName,
    x: now.getTime() + DOWNLOAD_TICKET_TTL_MS,
  };
  return sealUrl(JSON.stringify(body), key);
}

export function openDownloadTicket(
  ticket: string,
  kind: DownloadKind,
  key: Buffer,
  now: Date = new Date(),
): { exportId: bigint; userId: bigint; fileName: string } | null {
  let body: unknown;
  try {
    body = JSON.parse(openUrl(ticket, key));
  } catch {
    return null;
  }
  if (!body || typeof body !== 'object') return null;
  if (!('k' in body) || body.k !== kind) return null;
  if (!('x' in body) || typeof body.x !== 'number' || body.x < now.getTime()) return null;
  if (!('e' in body) || typeof body.e !== 'string' || !/^\d+$/.test(body.e)) return null;
  if (!('u' in body) || typeof body.u !== 'string' || !/^\d+$/.test(body.u)) return null;
  if (!('f' in body) || typeof body.f !== 'string') return null;
  return { exportId: BigInt(body.e), userId: BigInt(body.u), fileName: body.f };
}
