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

export function logSafe(text: string, max = 400): string {
  return text.replace(URL_IN_TEXT, '<url>').replace(/\s+/g, ' ').trim().slice(0, max);
}
