import { API_BASE } from '@/lib/apiClient';
import { useAuthStore } from '@/stores/authStore';
import { streamingApi } from './streaming.api';

const pending = new Set<Promise<void>>();
const openStreams = new Set<string>();

export const SETTLE_STOPS_CAP_MS = 5_000;

export function trackStream(token: string): void {
  openStreams.add(token);
}

export function forgetStream(token: string): void {
  openStreams.delete(token);
}

export function stopStream(token: string): Promise<void> {
  if (!openStreams.delete(token) || !useAuthStore.getState().accessToken) return Promise.resolve();
  const request = new Promise<unknown>((resolve) => resolve(streamingApi.stopLive(token))).then(
    () => undefined,
    () => undefined,
  );
  pending.add(request);
  void request.then(() => pending.delete(request));
  return request;
}

export async function settlePendingStops(capMs = SETTLE_STOPS_CAP_MS): Promise<void> {
  if (pending.size === 0) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    Promise.all([...pending]),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, capMs);
    }),
  ]);
  clearTimeout(timer);
}

export function stopOpenStreams(): void {
  for (const token of openStreams) stopStreamOnPageHide(token);
}

export function stopStreamOnPageHide(token: string): void {
  openStreams.delete(token);
  const accessToken = useAuthStore.getState().accessToken;
  if (!accessToken || typeof fetch !== 'function') return;
  try {
    void fetch(`${API_BASE}/streams/${encodeURIComponent(token)}/stop`, {
      method: 'POST',
      keepalive: true,
      credentials: 'include',
      headers: { Authorization: `Bearer ${accessToken}` },
    }).catch(() => undefined);
  } catch {
    return undefined;
  }
}
