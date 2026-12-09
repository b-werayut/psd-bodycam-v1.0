import type { Translate } from '@/i18n/LanguageProvider';

export type UsageDurationLabels = {
  hours: (hours: number) => string;
  minutes: (minutes: number) => string;
  hoursMinutes: (hours: number, minutes: number) => string;
};

export function usageDuration(seconds: number, labels: UsageDurationLabels): string {
  const totalMinutes = Number.isFinite(seconds) ? Math.max(0, Math.round(seconds / 60)) : 0;
  if (totalMinutes < 60) return labels.minutes(totalMinutes);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes === 0 ? labels.hours(hours) : labels.hoursMinutes(hours, minutes);
}

export function usageDurationLabels(t: Translate): UsageDurationLabels {
  return {
    hours: (hours) => t('dashboard.usage.hours', { hours }),
    minutes: (minutes) => t('dashboard.usage.minutes', { minutes }),
    hoursMinutes: (hours, minutes) => t('dashboard.usage.hoursMinutes', { hours, minutes }),
  };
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
