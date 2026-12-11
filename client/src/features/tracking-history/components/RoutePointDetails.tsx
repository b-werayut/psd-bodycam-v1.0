import { Clock3, MapPin } from 'lucide-react';

import { useLanguage } from '@/i18n/useLanguage';
import { formatDuration } from '@/lib/duration';
import { formatDayMonthYear, formatTime } from '@/lib/time';
import type { RouteHistory, RouteStop } from '../history.contract';
import { CoordinatesCopy } from './CoordinatesCopy';

type RoutePointDetailsProps =
  | { kind: 'start' | 'end'; point: NonNullable<RouteHistory['start']> }
  | { kind: 'stop'; point: RouteStop };

export function RoutePointDetails(props: RoutePointDetailsProps) {
  const { t, language } = useLanguage();
  const { kind, point } = props;
  const title = props.kind === 'stop'
    ? t('tracking.history.stopTitle', { index: props.point.index })
    : t(props.kind === 'start' ? 'tracking.history.start' : 'tracking.history.end');

  return (
    <div className="route-point-details" data-kind={kind}>
      <div className="route-point-details__heading">
        <span className="route-point-details__dot" aria-hidden="true" />
        <div>
          <h3 className="route-point-details__title">{title}</h3>
          {props.kind === 'stop' ? (
            <span className="route-point-details__date">{formatDayMonthYear(props.point.startAt, language)}</span>
          ) : null}
        </div>
      </div>
      <div className="route-point-details__timeline">
        {props.kind === 'stop' ? (
          <>
            <div className="route-point-details__row">
              <Clock3 className="route-point-details__icon" aria-hidden="true" />
              <div>
                <div className="route-point-details__time">
                  {t('tracking.history.stopArrival')}{' '}
                  <time dateTime={props.point.startAt}>{formatTime(props.point.startAt, language, { seconds: true })}</time>
                </div>
              </div>
            </div>
            <div className="route-point-details__row">
              <Clock3 className="route-point-details__icon" aria-hidden="true" />
              <div>
                <div className="route-point-details__time">
                  {t('tracking.history.stopDeparture')}{' '}
                  <time dateTime={props.point.endAt}>{formatTime(props.point.endAt, language, { seconds: true })}</time>
                </div>
                {formatDayMonthYear(props.point.startAt, language) !== formatDayMonthYear(props.point.endAt, language) ? (
                  <span className="route-point-details__date">{formatDayMonthYear(props.point.endAt, language)}</span>
                ) : null}
                <span className="route-point-details__date">
                  {t('tracking.history.stopDuration', { duration: formatDuration(props.point.seconds, language) })}
                </span>
              </div>
            </div>
          </>
        ) : (
          <div className="route-point-details__row">
            <Clock3 className="route-point-details__icon" aria-hidden="true" />
            <div>
              <time className="route-point-details__time" dateTime={props.point.at}>
                {formatTime(props.point.at, language, { seconds: true })}
              </time>
              <span className="route-point-details__date">{formatDayMonthYear(props.point.at, language)}</span>
            </div>
          </div>
        )}
        <div className="route-point-details__row route-point-details__coordinates">
          <MapPin className="route-point-details__icon" aria-hidden="true" />
          <CoordinatesCopy lat={point.lat} lng={point.lng} label={title} />
        </div>
      </div>
    </div>
  );
}
