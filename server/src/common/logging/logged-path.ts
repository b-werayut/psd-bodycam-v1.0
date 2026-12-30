const STREAM_TOKEN = /^(\/api\/streams\/)[^/]+(?=\/)/;

export function loggedPath(url: string | undefined): string {
  const [path = ''] = (url ?? '').split('?', 1);
  return path.replace(STREAM_TOKEN, '$1***');
}
