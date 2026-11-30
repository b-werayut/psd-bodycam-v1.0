export function hoursText(seconds: number): string {
  return (seconds / 3600).toFixed(1);
}

export function runningDuration(
  startedAt: string,
  nowMs: number,
  labels: { hours: (value: string) => string; minutes: (value: string) => string },
): string {
  const started = new Date(startedAt).getTime();
  const totalSeconds = Number.isNaN(started) ? 0 : Math.max(0, Math.floor((nowMs - started) / 1000));
  const totalMinutes = Math.floor(totalSeconds / 60);
  if (totalMinutes < 60) return labels.minutes(String(totalMinutes));
  const hours = Math.floor(totalMinutes / 60);
  return labels.hours(`${hours}:${String(totalMinutes % 60).padStart(2, '0')}`);
}
