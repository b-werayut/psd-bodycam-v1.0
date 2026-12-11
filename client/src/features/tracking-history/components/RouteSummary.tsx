import { useLanguage } from '@/i18n/useLanguage';
import { formatTime } from '@/lib/time';
import { cn } from '@/lib/utils';
import type { RouteHistory } from '../history.contract';
import { spansYears } from '../historyRange';
import { dayLabel, distanceText } from '../historyTimeline';
import { CoordinatesCopy } from './CoordinatesCopy';

type Endpoint = NonNullable<RouteHistory['start']>;

const ENDPOINT_KIND = {
  start: { labelKey: 'tracking.history.start', dot: 'bg-success' },
  end: { labelKey: 'tracking.history.end', dot: 'bg-destructive' },
} as const;

export function RouteSummary({ route, stops, onFocus }: {
  route: RouteHistory;
  stops: number;
  onFocus: (point: [number, number]) => void;
}) {
  const { t, language } = useLanguage();
  const endpoints = (['start', 'end'] as const).flatMap((kind) => {
    const point = route[kind];
    return point ? [{ kind, point }] : [];
  });
  const withYear = spansYears(route);
  const clock = (point: Endpoint) => `${dayLabel(point.at, language, withYear)} ${formatTime(point.at, language, { seconds: true })}`;

  return (
    <section data-slot="route-summary" aria-label={t('tracking.history.routeSummary')}
      className="overflow-hidden rounded-lg border border-border bg-muted/40">
      {endpoints.length ? (
        <ol className="flex flex-col px-1 py-1.5">
          {endpoints.map(({ kind, point }, index) => {
            const label = t(ENDPOINT_KIND[kind].labelKey);
            return (
              <li key={kind} data-kind={kind} className="relative pl-6">
                <span aria-hidden="true"
                  className={cn('absolute left-2 top-3.5 size-2.5 rounded-full ring-2 ring-card', ENDPOINT_KIND[kind].dot)} />
                {index < endpoints.length - 1 ? (
                  <span aria-hidden="true" className="absolute bottom-0 left-[0.8125rem] top-7 w-px bg-border" />
                ) : null}
                <button type="button" onClick={() => onFocus([point.lat, point.lng])}
                  className="flex w-full items-baseline justify-between gap-3 rounded-md px-2 pt-2 text-left text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="font-medium">{label}</span>
                  <time dateTime={point.at} className="text-xs tabular-nums text-muted-foreground">{clock(point)}</time>
                </button>
                <CoordinatesCopy lat={point.lat} lng={point.lng} label={label} className="px-2 pb-1.5 text-muted-foreground" />
              </li>
            );
          })}
        </ol>
      ) : null}
      <dl className={cn('grid grid-cols-2', endpoints.length && 'border-t border-border')}>
        <div className="flex min-w-0 flex-col gap-0.5 px-3 py-2.5">
          <dt className="text-caption text-muted-foreground">{t('tracking.history.totalDistanceLabel')}</dt>
          <dd className="text-base font-semibold tabular-nums">
            {distanceText(route.totalDistanceM, route.totalDistanceApprox, language)}
          </dd>
        </div>
        <div className="flex min-w-0 flex-col gap-0.5 border-l border-border px-3 py-2.5">
          <dt className="text-caption text-muted-foreground">{t('tracking.history.stopCountLabel')}</dt>
          <dd className="text-base font-semibold tabular-nums">{t('tracking.history.stopCount', { stops })}</dd>
        </div>
      </dl>
    </section>
  );
}
