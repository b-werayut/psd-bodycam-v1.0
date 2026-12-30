import { itemAt } from '../../common/validation/present';
export type HlsSegment = { url: string; durationSeconds: number; sequence: number };

export type HlsVariant = { url: string; bandwidth: number | null };

export type HlsUnsupported = { message: string; detail: string };

export type HlsMediaPlaylist = {
  kind: 'media';
  segments: HlsSegment[];
  mapUrl: string | null;
  targetDurationSeconds: number | null;
  endList: boolean;
  unsupported: HlsUnsupported | null;
};

export type HlsMasterPlaylist = { kind: 'master'; variants: HlsVariant[] };

export type HlsPlaylist = HlsMediaPlaylist | HlsMasterPlaylist;

const ATTR = /(?:^|,)\s*([A-Z0-9-]+)=("[^"]*"|[^,]*)/g;

function attributes(line: string): Record<string, string> {
  const out: Record<string, string> = {};
  const body = line.slice(line.indexOf(':') + 1);
  for (const match of body.matchAll(ATTR)) {
    out[itemAt(match, 1)] = itemAt(match, 2).replace(/(?:^")|(?:"$)/g, '');
  }
  return out;
}

function resolveUrl(uri: string, baseUrl: string): string {
  try {
    return new URL(uri, baseUrl).toString();
  } catch {
    return uri;
  }
}

export function parsePlaylist(body: string, baseUrl: string): HlsPlaylist {
  const lines = body.split(/\r?\n/).map((line) => line.trim());

  if (lines.some((line) => line.startsWith('#EXT-X-STREAM-INF'))) {
    const variants: HlsVariant[] = [];
    for (let i = 0; i < lines.length; i += 1) {
      const line = itemAt(lines, i);
      if (!line.startsWith('#EXT-X-STREAM-INF')) continue;
      const uri = lines.slice(i + 1).find((next) => next && !next.startsWith('#'));
      if (!uri) continue;
      const bandwidth = Number(attributes(line).BANDWIDTH);
      variants.push({
        url: resolveUrl(uri, baseUrl),
        bandwidth: Number.isFinite(bandwidth) ? bandwidth : null,
      });
    }
    return { kind: 'master', variants };
  }

  const segments: HlsSegment[] = [];
  let sequence = 0;
  let pendingDuration: number | null = null;
  let mapUrl: string | null = null;
  let targetDurationSeconds: number | null = null;
  let endList = false;
  let unsupported: HlsUnsupported | null = null;

  for (const line of lines) {
    if (!line) continue;
    if (line.startsWith('#EXT-X-MEDIA-SEQUENCE:')) {
      const value = Number(line.slice('#EXT-X-MEDIA-SEQUENCE:'.length));
      if (Number.isInteger(value) && value >= 0) sequence = value;
    } else if (line.startsWith('#EXT-X-TARGETDURATION:')) {
      const value = Number(line.slice('#EXT-X-TARGETDURATION:'.length));
      if (Number.isFinite(value) && value > 0) targetDurationSeconds = value;
    } else if (line.startsWith('#EXTINF:')) {
      const value = Number(line.slice('#EXTINF:'.length).split(',')[0]);
      pendingDuration = Number.isFinite(value) && value >= 0 ? value : 0;
    } else if (line.startsWith('#EXT-X-MAP')) {
      const uri = attributes(line).URI;
      if (!uri) continue;
      const resolved = resolveUrl(uri, baseUrl);
      if (mapUrl && mapUrl !== resolved) {
        unsupported ??= {
          message: 'playlist มี init segment (EXT-X-MAP) หลายชุด',
          detail: 'playlist has several EXT-X-MAP init segments',
        };
      }
      mapUrl ??= resolved;
    } else if (line.startsWith('#EXT-X-KEY')) {
      const method = (attributes(line).METHOD ?? '').toUpperCase();
      if (method && method !== 'NONE') {
        unsupported ??= {
          message: 'playlist ถูกเข้ารหัส ระบบยังแปลงไม่ได้',
          detail: `playlist is encrypted (EXT-X-KEY METHOD=${method.slice(0, 40)})`,
        };
      }
    } else if (line.startsWith('#EXT-X-BYTERANGE')) {
      unsupported ??= {
        message: 'playlist ใช้ segment แบบ byte-range ระบบยังแปลงไม่ได้',
        detail: 'playlist uses EXT-X-BYTERANGE segments',
      };
    } else if (line === '#EXT-X-ENDLIST') {
      endList = true;
    } else if (!line.startsWith('#')) {
      segments.push({
        url: resolveUrl(line, baseUrl),
        durationSeconds: pendingDuration ?? 0,
        sequence,
      });
      sequence += 1;
      pendingDuration = null;
    }
  }

  return { kind: 'media', segments, mapUrl, targetDurationSeconds, endList, unsupported };
}

export function pickVariant(variants: HlsVariant[]): HlsVariant | null {
  let best: HlsVariant | null = null;
  for (const variant of variants) {
    if (!best || (variant.bandwidth ?? 0) > (best.bandwidth ?? 0)) best = variant;
  }
  return best;
}

export function mergeSegments(known: HlsSegment[], fresh: HlsSegment[]): HlsSegment[] {
  const last = known.length ? itemAt(known, known.length - 1).sequence : -1;
  return [...known, ...fresh.filter((segment) => segment.sequence > last)];
}

export function coveredSeconds(segments: HlsSegment[]): number {
  return segments.reduce((sum, segment) => sum + segment.durationSeconds, 0);
}

export function playlistSettled(input: {
  endList: boolean;
  coveredSeconds: number;
  requestedSeconds: number;
  targetDurationSeconds: number | null;
  idleMs: number;
  idleLimitMs: number;
}): boolean {
  if (input.endList) return true;
  const tolerance = input.targetDurationSeconds ?? 2;
  if (input.coveredSeconds >= input.requestedSeconds - tolerance) return true;
  return input.idleMs >= input.idleLimitMs;
}
