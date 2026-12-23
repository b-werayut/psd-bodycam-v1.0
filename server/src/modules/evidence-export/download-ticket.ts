import { openUrl, sealUrl } from '../streaming/url-seal';
import type { EvidenceExportId, GpsExportId, UserId } from '../../db/ids';
import { isRecord } from '../../common/validation/record';

export const DOWNLOAD_TICKET_TTL_MS = 60_000;

type ExportIds = { 'evidence-export': EvidenceExportId; 'gps-export': GpsExportId };

export type DownloadKind = keyof ExportIds;

type TicketPayload = { k: DownloadKind; e: string; u: string; f: string; x: number };

export function sealDownloadTicket<Kind extends DownloadKind>(
  payload: { kind: Kind; exportId: ExportIds[Kind]; userId: UserId; fileName: string },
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

export function openDownloadTicket<Kind extends DownloadKind>(
  ticket: string,
  kind: Kind,
  key: Buffer,
  now: Date = new Date(),
): { exportId: ExportIds[Kind]; userId: UserId; fileName: string } | null {
  let body: unknown;
  try {
    body = JSON.parse(openUrl(ticket, key));
  } catch {
    return null;
  }
  if (!isRecord(body) || body.k !== kind) return null;
  if (typeof body.x !== 'number' || body.x < now.getTime()) return null;
  if (typeof body.e !== 'string' || !/^\d+$/.test(body.e)) return null;
  if (typeof body.u !== 'string' || !/^\d+$/.test(body.u)) return null;
  if (typeof body.f !== 'string') return null;
  return { exportId: BigInt(body.e), userId: BigInt(body.u), fileName: body.f };
}
