import { Check, Loader2 } from 'lucide-react';
import { useId } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { TranslationKey } from '@/i18n/locales/th';
import { useLanguage } from '@/i18n/useLanguage';
import { formatDateTime } from '@/lib/time';
import { cn } from '@/lib/utils';
import type { AlertAction, AlertRow } from './alerts.api';
import { SEVERITY_ICON, SEVERITY_LABEL, SEVERITY_SURFACE } from './alertSeverity';
import { alertCameraText, severityTone } from './alertView';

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
  const camera = alert.device ? alertCameraText(alert.device, t) : null;

  const titleId = useId();

  return (
    <li className="alert-row transition-colors hover:bg-muted/40 focus-within:bg-muted/40 motion-reduce:transition-none">
      <Badge
        variant="outline"
        data-severity={tone}
        className={cn('w-fit gap-1.5 rounded-md border-transparent px-2 py-1 font-medium leading-4', SEVERITY_SURFACE[tone])}
      >
        <Icon aria-hidden="true" className="size-3.5 shrink-0" />
        {t(SEVERITY_LABEL[tone])}
      </Badge>

      <div className="alert-event min-w-0 space-y-0.5">
        <h2 id={titleId} className="text-control font-semibold text-ink">{alert.title}</h2>
        {alert.message ? (
          <p className="max-w-[80ch] text-control leading-5 text-muted-foreground">{alert.message}</p>
        ) : null}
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

      <p className="alert-source min-w-0 space-y-0.5">
        {camera ? <span className="block text-control font-medium">{camera}</span> : null}
        <time dateTime={alert.occurredAt} className="block text-caption tabular-nums text-muted-foreground">
          {t('alerts.meta.occurred', { time: when(alert.occurredAt) })}
        </time>
      </p>

      {actions.length > 0 ? (
        <div role="group" aria-labelledby={titleId} className="alert-actions flex flex-wrap justify-end gap-2">
          {actions.map((action) => (
            <Button
              key={action}
              type="button"
              variant={action === 'acknowledge' ? 'secondary' : 'outline'}
              size="sm"
              className={cn(
                'gap-1.5 px-3 aria-disabled:cursor-wait aria-disabled:opacity-60',
                action === 'acknowledge'
                  ? 'bg-accent text-accent-foreground hover:bg-primary hover:text-primary-foreground'
                  : 'border-border bg-card font-medium',
              )}
              aria-busy={busy === action || undefined}
              aria-disabled={busy !== null || undefined}
              onClick={() => {
                if (busy === null) handlers[action]();
              }}
            >
              {busy === action ? (
                <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
              ) : action === 'acknowledge' ? (
                <Check aria-hidden="true" />
              ) : null}
              {t(ACTION_LABEL[action])}
            </Button>
          ))}
        </div>
      ) : null}
    </li>
  );
}
