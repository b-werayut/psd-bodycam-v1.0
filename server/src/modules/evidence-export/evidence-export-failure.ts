export class ExportFailure extends Error {
  constructor(
    message: string,
    readonly detail?: string,
  ) {
    super(message);
    this.name = 'ExportFailure';
  }
}

const URL_IN_TEXT = /\b[a-z][a-z0-9+.-]*:\/\/\S+/gi;
const THAI = /[฀-๿]/;
const MAX_USER_MESSAGE = 500;

export function logSafe(text: string, max = 400): string {
  return text.replace(URL_IN_TEXT, '<url>').replace(/\s+/g, ' ').trim().slice(0, max);
}

export function failureUserMessage(error: unknown, fallback: string): string {
  return error instanceof ExportFailure && THAI.test(error.message) ? error.message.slice(0, MAX_USER_MESSAGE) : fallback;
}

export function failureLogReason(error: unknown): string {
  const raw = error instanceof ExportFailure ? (error.detail ?? '') : error instanceof Error ? error.message : '';
  return raw ? `: ${logSafe(raw)}` : '';
}
