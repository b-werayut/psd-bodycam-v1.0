import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { once } from 'node:events';

import { looksLikePlaylist } from '../streaming/hls-rewrite';
import { ExportFailure } from './evidence-export-failure';
import { LiveStreamProvider } from '../streaming/live-stream.provider';
import {
  coveredSeconds,
  mergeSegments,
  parsePlaylist,
  pickVariant,
  playlistSettled,
  type HlsSegment,
} from './hls-playlist';
import { itemAt } from '../../common/validation/present';
import { errorMessage } from '../../common/errors/describe-error';

export type MediaDeps = {
  fetchText(url: string, signal: AbortSignal): Promise<{ body: string; contentType: string | null }>;
  fetchBytes(url: string, signal: AbortSignal): Promise<Buffer>;
  sleep(ms: number, signal: AbortSignal): Promise<void>;
  now(): number;
  assertAllowed(url: string): void;
};

const REQUEST_TIMEOUT_MS = 90_000;
const SEGMENT_ATTEMPTS = 3;
const PLAYLIST_IDLE_LIMIT_MS = 60_000;

export const PLAYBACK_TAIL_PAD_SECONDS = 10;

export function playbackRequestEnd(endAt: Date, now: Date): Date {
  const padded = endAt.getTime() + PLAYBACK_TAIL_PAD_SECONDS * 1000;
  return new Date(Math.max(endAt.getTime(), Math.min(padded, now.getTime())));
}

export function segmentsCovering(segments: HlsSegment[], requestedSeconds: number): HlsSegment[] {
  let covered = 0;
  for (let i = 0; i < segments.length; i += 1) {
    covered += itemAt(segments, i).durationSeconds;
    if (covered >= requestedSeconds) return segments.slice(0, i + 1);
  }
  return segments;
}

function withTimeout(signal: AbortSignal): AbortSignal {
  return AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]);
}

function vendorFailure(error: unknown): string {
  if (error instanceof Error && error.name === 'TimeoutError') {
    return `แพลตฟอร์มกล้องไม่ตอบภายใน ${REQUEST_TIMEOUT_MS / 1000} วินาที`;
  }
  return 'แพลตฟอร์มกล้องตอบกลับไม่สำเร็จ';
}

const rawReason = (error: unknown): string => {
  if (error instanceof ExportFailure) return error.detail ?? 'export failure without detail';
  return errorMessage(error);
};

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECTS = 3;

async function fetchAllowed(url: string, signal: AbortSignal): Promise<Response> {
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const res = await fetch(current, { signal: withTimeout(signal), redirect: 'manual' });
    if (!REDIRECT_STATUSES.has(res.status)) return res;
    await res.body?.cancel().catch(() => undefined);
    const location = res.headers.get('location');
    if (!location || hop === MAX_REDIRECTS) throw new ExportFailure('แพลตฟอร์มกล้องส่งต่อไปยังที่อื่นไม่ถูกต้อง', 'invalid or too many redirects');
    current = new URL(location, current).href;
    defaultMediaDeps.assertAllowed(current);
  }
  throw new ExportFailure('แพลตฟอร์มกล้องส่งต่อไปยังที่อื่นไม่ถูกต้อง', 'too many redirects');
}

export const defaultMediaDeps: MediaDeps = {
  async fetchText(url, signal) {
    const res = await fetchAllowed(url, signal);
    if (!res.ok) throw new ExportFailure(`แพลตฟอร์มกล้องตอบ ${res.status}`, `HTTP ${res.status}`);
    return { body: await res.text(), contentType: res.headers.get('content-type') };
  },
  async fetchBytes(url, signal) {
    const res = await fetchAllowed(url, signal);
    if (!res.ok) throw new ExportFailure(`แพลตฟอร์มกล้องตอบ ${res.status}`, `HTTP ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  },
  sleep(ms, signal) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, ms);
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          reject(signal.reason instanceof Error ? signal.reason : new ExportFailure('ยกเลิกแล้ว', 'aborted'));
        },
        { once: true },
      );
    });
  },
  now: () => Date.now(),
  assertAllowed: (url) => {
    new LiveStreamProvider().assertAllowed(url);
  },
};

export type CollectedMedia = {
  segments: HlsSegment[];
  mapUrl: string | null;
  inputFormat: 'mpegts' | 'mov';
};

async function loadPlaylist(url: string, deps: MediaDeps, signal: AbortSignal) {
  deps.assertAllowed(url);
  let fetched: Awaited<ReturnType<MediaDeps['fetchText']>>;
  try {
    fetched = await deps.fetchText(url, signal);
  } catch (error) {
    if (signal.aborted) throw error;
    throw new ExportFailure(`ดึง playlist ไม่สำเร็จ: ${vendorFailure(error)}`, rawReason(error));
  }
  const { body, contentType } = fetched;
  if (!looksLikePlaylist(contentType, body)) {
    throw new ExportFailure('แพลตฟอร์มกล้องไม่ได้ส่ง playlist กลับมา', 'response is not an HLS playlist');
  }
  return parsePlaylist(body, url);
}

export async function collectSegments(
  vendorUrl: string,
  requestedSeconds: number,
  deps: MediaDeps,
  signal: AbortSignal,
): Promise<CollectedMedia> {
  let playlistUrl = vendorUrl;
  let playlist = await loadPlaylist(playlistUrl, deps, signal);
  if (playlist.kind === 'master') {
    const variant = pickVariant(playlist.variants);
    if (!variant) throw new ExportFailure('playlist หลักไม่มี variant ให้เลือก', 'master playlist has no variant');
    playlistUrl = variant.url;
    playlist = await loadPlaylist(playlistUrl, deps, signal);
    if (playlist.kind === 'master') throw new ExportFailure('playlist ซ้อนกันหลายชั้น ระบบยังไม่รองรับ', 'nested master playlists');
  }
  if (playlist.unsupported) throw new ExportFailure(playlist.unsupported.message, playlist.unsupported.detail);

  let segments = playlist.segments;
  let lastGrowthAt = deps.now();
  while (
    !playlistSettled({
      endList: playlist.endList,
      coveredSeconds: coveredSeconds(segments),
      requestedSeconds,
      targetDurationSeconds: playlist.targetDurationSeconds,
      idleMs: deps.now() - lastGrowthAt,
      idleLimitMs: PLAYLIST_IDLE_LIMIT_MS,
    })
  ) {
    const waitMs = Math.max(1000, ((playlist.targetDurationSeconds ?? 2) * 1000) / 2);
    await deps.sleep(waitMs, signal);
    const next = await loadPlaylist(playlistUrl, deps, signal);
    if (next.kind !== 'media') throw new ExportFailure('playlist เปลี่ยนรูปแบบระหว่างโหลดซ้ำ', 'playlist changed kind on reload');
    if (next.unsupported) throw new ExportFailure(next.unsupported.message, next.unsupported.detail);
    const merged = mergeSegments(segments, next.segments);
    if (merged.length > segments.length) lastGrowthAt = deps.now();
    segments = merged;
    playlist = next;
  }

  if (segments.length === 0) throw new ExportFailure('ไม่พบภาพในช่วงเวลานี้ (playlist ว่าง)', 'playlist has no segments');
  return {
    segments: segmentsCovering(segments, requestedSeconds),
    mapUrl: playlist.mapUrl,
    inputFormat: playlist.mapUrl ? 'mov' : 'mpegts',
  };
}

export function ffmpegRemuxArgs(inputFormat: CollectedMedia['inputFormat'], outFile: string): string[] {
  return [
    '-hide_banner',
    '-loglevel', 'error',
    '-protocol_whitelist', 'pipe',
    '-fflags', '+genpts+discardcorrupt',
    '-f', inputFormat,
    '-i', 'pipe:0',
    '-map', '0:v:0',
    '-map', '0:a:0?',
    '-c:v', 'copy',
    '-c:a', 'aac',
    '-movflags', '+faststart',
    '-y', outFile,
  ];
}

async function fetchSegmentWithRetry(
  url: string,
  label: string,
  deps: MediaDeps,
  signal: AbortSignal,
): Promise<Buffer> {
  deps.assertAllowed(url);
  let lastError: unknown;
  for (let attempt = 1; attempt <= SEGMENT_ATTEMPTS; attempt += 1) {
    try {
      return await deps.fetchBytes(url, signal);
    } catch (error) {
      if (signal.aborted) throw error;
      lastError = error;
      if (attempt < SEGMENT_ATTEMPTS) await deps.sleep(attempt * 1000, signal);
    }
  }
  throw new ExportFailure(
    `ดึง ${label} ไม่สำเร็จหลังลองครบ ${SEGMENT_ATTEMPTS} ครั้ง: ${vendorFailure(lastError)}`,
    rawReason(lastError),
  );
}

export async function remuxToMp4(input: {
  media: CollectedMedia;
  outFile: string;
  ffmpegPath: string;
  deps: MediaDeps;
  signal: AbortSignal;
  onProgress: (done: number, total: number) => void | Promise<void>;
}): Promise<void> {
  const { media, deps, signal } = input;
  const child = spawn(input.ffmpegPath, ffmpegRemuxArgs(media.inputFormat, input.outFile), {
    stdio: ['pipe', 'ignore', 'pipe'],
    windowsHide: true,
  });

  const state: { stderr: string; spawnError: Error | null; exited: boolean } = {
    stderr: '',
    spawnError: null,
    exited: false,
  };
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk: string) => {
    state.stderr = (state.stderr + chunk).slice(-2000);
  });

  const exited = new Promise<number | null>((resolve) => {
    child.on('error', (error: NodeJS.ErrnoException) => {
      state.spawnError =
        error.code === 'ENOENT'
          ? new ExportFailure('ไม่พบโปรแกรมแปลงไฟล์บนเครื่องประมวลผล ให้แจ้งผู้ดูแลระบบ', `ffmpeg not found at '${input.ffmpegPath}'. Install it or set FFMPEG_PATH`)
          : error;
      state.exited = true;
      resolve(null);
    });
    child.on('close', (code) => {
      state.exited = true;
      resolve(code);
    });
  });
  child.stdin.on('error', () => undefined);

  const kill = () => child.kill('SIGKILL');
  signal.addEventListener('abort', kill, { once: true });

  const write = async (chunk: Buffer): Promise<boolean> => {
    if (state.exited) return false;
    if (!child.stdin.write(chunk)) {
      await Promise.race([once(child.stdin, 'drain').catch(() => undefined), exited]);
    }
    return !state.exited;
  };

  try {
    const total = media.segments.length;
    if (
      media.mapUrl &&
      !(await write(await fetchSegmentWithRetry(media.mapUrl, 'init segment', deps, signal)))
    ) {
      throw new ExportFailure('ตัวแปลงไฟล์หยุดก่อนรับ init segment', `ffmpeg stopped before the init segment: ${state.stderr.trim()}`);
    }
    for (let i = 0; i < total; i += 1) {
      const bytes = await fetchSegmentWithRetry(
        itemAt(media.segments, i).url,
        `segment ${i + 1}/${total}`,
        deps,
        signal,
      );
      if (!(await write(bytes))) {
        await exited;
        if (signal.aborted) {
          throw signal.reason instanceof Error ? signal.reason : new ExportFailure('ยกเลิกการแปลงไฟล์', 'aborted');
        }
        throw new ExportFailure(
          `ตัวแปลงไฟล์หยุดก่อนได้ภาพครบ (segment ${i + 1}/${total})`,
          `ffmpeg stopped early at segment ${i + 1}/${total}: ${state.stderr.trim()}`,
        );
      }
      await input.onProgress(i + 1, total);
    }
    child.stdin.end();
    const code = await exited;
    if (state.spawnError) throw state.spawnError;
    if (signal.aborted) {
      throw signal.reason instanceof Error ? signal.reason : new ExportFailure('ยกเลิกการแปลงไฟล์', 'aborted');
    }
    if (code !== 0) {
      const detail = state.stderr.trim().split(/\r?\n/).slice(-3).join('; ');
      throw new ExportFailure('แปลงไฟล์ไม่สำเร็จ', `ffmpeg exit ${String(code)}${detail ? `: ${detail}` : ''}`);
    }
  } catch (error) {
    kill();
    await exited;
    throw state.spawnError ?? error;
  } finally {
    signal.removeEventListener('abort', kill);
  }
}

export async function fileDigest(path: string): Promise<{ sha256: string; size: number }> {
  const hash = createHash('sha256');
  let size = 0;
  const chunks: AsyncIterable<Buffer> = createReadStream(path);
  for await (const chunk of chunks) {
    hash.update(chunk);
    size += chunk.length;
  }
  return { sha256: hash.digest('hex'), size };
}
