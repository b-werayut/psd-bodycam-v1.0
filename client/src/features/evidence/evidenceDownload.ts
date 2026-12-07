import { bangkokDateOf } from '@/features/tracking-history/historyRange';
import { EVIDENCE_EXPORT_STATUS, evidenceExportStatusSchema, type EvidenceExportStatus } from './evidenceExports.api';

export type DownloadState = 'idle' | 'queued' | 'processing' | 'ready' | 'failed' | 'expired';

const STATE_BY_STATUS = {
  [EVIDENCE_EXPORT_STATUS.QUEUED]: 'queued',
  [EVIDENCE_EXPORT_STATUS.PROCESSING]: 'processing',
  [EVIDENCE_EXPORT_STATUS.READY]: 'ready',
  [EVIDENCE_EXPORT_STATUS.FAILED]: 'failed',
  [EVIDENCE_EXPORT_STATUS.EXPIRED]: 'expired',
} as const satisfies Record<EvidenceExportStatus, Exclude<DownloadState, 'idle'>>;

export function stateOfStatus(status: number): Exclude<DownloadState, 'idle'> {
  const parsed = evidenceExportStatusSchema.safeParse(status);
  return parsed.success ? STATE_BY_STATUS[parsed.data] : 'failed';
}

export const isPending = (state: DownloadState): boolean => state === 'queued' || state === 'processing';

export function downloadFileName({ workOrderNos, startAt }: { workOrderNos: readonly string[]; startAt: string }): string {
  const date = bangkokDateOf(new Date(startAt));
  const cleaned = workOrderNos.join('_').normalize('NFC').replace(/[<>:"/\\|?*\p{Cc}\p{Cs}]/gu, '-').trim();
  const encoder = new TextEncoder();
  let prefix = '';
  for (const character of cleaned) {
    if (encoder.encode(prefix + character).length > 240) break;
    prefix += character;
  }
  return `${prefix ? `${prefix}_` : ''}${date}.mp4`;
}

export function formatFileSize(bytes: string | null): string | null {
  if (bytes === null) return null;
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return null;
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(2)} GB`;
  if (n >= 1024 ** 2) return `${Math.round(n / 1024 ** 2)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

export function resolveDownloadUrl(url: string, apiBase: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  if (/^https?:\/\//i.test(apiBase)) return new URL(url, apiBase).toString();
  return url;
}

export function triggerBrowserDownload(url: string, fileName: string, doc: Document = document): void {
  const anchor = doc.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  doc.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}
