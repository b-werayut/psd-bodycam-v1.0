import { parseJson } from '../validation/json';
import { isRecord } from '../validation/record';

export function parseDssBody(text: string): unknown {
  const payload = parseJson(text);
  if (payload === undefined) throw new Error('DSS returned an invalid JSON body');
  return payload;
}

export function dssReplyCode(payload: unknown): unknown {
  return isRecord(payload) ? payload.code : undefined;
}

export function dssVideoUrl(payload: unknown): string | null {
  const data = isRecord(payload) ? payload.data : null;
  return isRecord(data) && typeof data.video_url === 'string' ? data.video_url : null;
}
