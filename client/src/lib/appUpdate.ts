const MIN_PAGE_AGE_MS = 30_000;
const ANSWER_LIMIT_MS = 5_000;

async function servedDocument(): Promise<string> {
  const response = await fetch('/', { cache: 'no-store', signal: AbortSignal.timeout(ANSWER_LIMIT_MS) });
  return response.ok ? response.text() : '';
}

export async function shouldReloadForUpdate(): Promise<boolean> {
  const runningEntry = document.querySelector('script[type="module"][src]')?.getAttribute('src');
  if (!runningEntry || performance.now() < MIN_PAGE_AGE_MS) return false;
  const served = await servedDocument().catch(() => '');
  return served !== '' && !served.includes(runningEntry);
}
