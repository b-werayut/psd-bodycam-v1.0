import { Info, Loader2, OctagonAlert, TriangleAlert, type LucideIcon } from 'lucide-react';

import { StatusBadge } from '@/components/command-center/StatusBadge';
import { Button } from '@/components/ui/button';
import type { Translate } from '@/i18n/LanguageProvider';
import type { TranslationKey } from '@/i18n/locales/th';
import { useLanguage } from '@/i18n/useLanguage';
import { formatDateTime } from '@/lib/time';
import { cn } from '@/lib/utils';
import type { AlertAction, AlertRow } from './alerts.api';
import { severityTone, type SeverityTone } from './alertView';

const SEVERITY_LABEL: Readonly<Record<SeverityTone, TranslationKey>> = {
  destructive: 'alerts.severity.3',
  warning: 'alerts.severity.2',
  info: 'alerts.severity.1',
};

const SEVERITY_ICON: Readonly<Record<SeverityTone, LucideIcon>> = {
  destructive: OctagonAlert,
  warning: TriangleAlert,
  info: Info,
};

const ICON_TONE: Readonly<Record<SeverityTone, string>> = {
  destructive: 'bg-destructive/10 text-destructive',
  warning: 'bg-warning/15 text-warning-foreground',
  info: 'bg-info/10 text-info',
};

const ACTION_LABEL: Readonly<Record<AlertAction, TranslationKey>> = {
  acknowledge: 'alerts.action.acknowledge',
  resolve: 'alerts.action.resolve',
};

const ACTION_ORDER: readonly AlertAction[] = ['acknowledge', 'resolve'];

type AlertListItemProps = {
  alert: AlertRow;
  busy: AlertAction | null;
  onAcknowledge: () => void;
  onResolve: () => void;
};

export function AlertListItem({ alert, busy, onAcknowledge, onResolve }: AlertListItemProps) {
  const { t, language } = useLanguage();
  const tone = severityTone(alert.severity);
  const Icon = SEVERITY_ICON[tone];
  const when = (value: string) => formatDateTime(value, language);
  const actions = ACTION_ORDER.filter((action) => alert.availableActions.includes(action));
  const handlers: Record<AlertAction, () => void> = { acknowledge: onAcknowledge, resolve: onResolve };
  const camera = alert.device ? cameraText(alert.device, t) : null;

  return (
    <li className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-start sm:justify-between sm:gap-6 sm:px-5">
      <div className="flex min-w-0 gap-3">
        <span
          aria-hidden="true"
          className={cn('mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg', ICON_TONE[tone])}
        >
          <Icon size={16} strokeWidth={1.75} />
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          <StatusBadge tone={tone}>{t(SEVERITY_LABEL[tone])}</StatusBadge>
          <h2 className="break-words text-control font-semibold text-foreground">{alert.title}</h2>
          {alert.message ? (
            <p className="max-w-[80ch] break-words text-sm leading-6 text-muted-foreground">{alert.message}</p>
          ) : null}
          <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
            {camera ? <span>{camera}</span> : null}
            <span>{t('alerts.meta.occurred', { time: when(alert.occurredAt) })}</span>
          </p>
          {alert.acknowledgedAt ? (
            <p className="text-xs text-muted-foreground">
              {t('alerts.meta.acknowledged', {
                name: alert.acknowledgedBy?.name ?? '-',
                time: when(alert.acknowledgedAt),
              })}
            </p>
          ) : null}
          {alert.resolvedAt ? (
            <p className="text-xs text-muted-foreground">
              {alert.resolvedBySystem
                ? t('alerts.meta.resolvedBySystem', { time: when(alert.resolvedAt) })
                : t('alerts.meta.resolved', {
                    name: alert.resolvedBy?.name ?? '-',
                    time: when(alert.resolvedAt),
                  })}
            </p>
          ) : null}
        </div>
      </div>

      {actions.length > 0 ? (
        <div className="flex flex-wrap gap-2 pl-11 sm:shrink-0 sm:justify-end sm:pl-0">
          {actions.map((action) => (
            <Button
              key={action}
              type="button"
              variant="outline"
              className="min-h-11"
              aria-disabled={busy !== null || undefined}
              onClick={() => {
                if (busy === null) handlers[action]();
              }}
            >
              {busy === action ? (
                <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
              ) : null}
              {t(ACTION_LABEL[action])}
            </Button>
          ))}
        </div>
      ) : null}
    </li>
  );
}

function cameraText(
  device: NonNullable<AlertRow['device']>,
  t: Translate,
): string {
  const code = device.code ?? device.name ?? device.id;
  if (device.name && device.code && device.name !== device.code) {
    return t('alerts.meta.camera', { code: device.code, name: device.name });
  }
  return t('alerts.meta.cameraCode', { code });
}
