import { API_BASE } from '@/lib/apiClient';
import { useAuthStore } from '@/stores/authStore';
import { streamingApi } from './streaming.api';

const pending = new Set<Promise<void>>();

export const SETTLE_STOPS_CAP_MS = 5_000;

export function stopStream(token: string): Promise<void> {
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

export function stopStreamOnPageHide(token: string): void {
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
