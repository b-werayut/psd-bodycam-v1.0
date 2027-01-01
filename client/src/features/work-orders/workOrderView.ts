import type { StatusTone } from '@/components/command-center';
import type { TranslationKey } from '@/i18n/locales/th';
import type { Language } from '@/i18n/types';
import { formatDateTime } from '@/lib/time';
import { workOrderStatusSchema, type WorkOrderRow, type WorkOrderStatus } from './workOrders.api';

type StatusView = { labelKey: TranslationKey; tone: StatusTone };

const STATUS_VIEW = {
  1: { labelKey: 'workOrders.status.open', tone: 'success' },
  2: { labelKey: 'workOrders.status.closed', tone: 'neutral' },
  3: { labelKey: 'workOrders.status.cancelled', tone: 'destructive' },
  6: { labelKey: 'workOrders.status.planned', tone: 'info' },
} satisfies Record<WorkOrderStatus, StatusView>;

export function workOrderStatusView(status: number): StatusView {
  const parsed = workOrderStatusSchema.safeParse(status);
  return parsed.success ? STATUS_VIEW[parsed.data] : { labelKey: 'common.unknown', tone: 'neutral' };
}

type WindowSource = Pick<WorkOrderRow, 'status' | 'workWindow'> & {
  booking: Pick<WorkOrderRow['booking'], 'plannedStartAt'>;
};

export function workWindowText(
  row: WindowSource,
  language: Language,
): { key: TranslationKey; params: Record<string, string> } {
  if (row.workWindow) {
    const from = formatDateTime(row.workWindow.from, language);
    if (row.workWindow.to === null) return { key: 'workOrders.window.actualOpen', params: { from } };
    return {
      key: 'workOrders.window.actual',
      params: { from, to: formatDateTime(row.workWindow.to, language) },
    };
  }
  const ended = row.status === 2 || row.status === 3;
  if (row.booking.plannedStartAt) {
    return {
      key: ended ? 'workOrders.window.plannedOnly' : 'workOrders.window.planned',
      params: { plan: formatDateTime(row.booking.plannedStartAt, language) },
    };
  }
  return { key: ended ? 'workOrders.window.none' : 'workOrders.window.waiting', params: {} };
}

export const keepDateWithTime = (text: string) => text.replace(/(\d,?) (?=\d)/g, '$1\u00a0');

export type RouteHistoryTarget = { deviceId: string; startAt: string; endAt: string | null };
export type RouteHistoryLink = { target: RouteHistoryTarget } | { blockedKey: TranslationKey };

export function routeHistoryOf(row: Pick<WorkOrderRow, 'workWindow' | 'cameras'>): RouteHistoryLink {
  if (!row.workWindow) return { blockedKey: 'workOrders.routeHistory.noWindow' };
  const deviceId = row.cameras.find((camera) => camera.deviceId)?.deviceId;
  if (!deviceId) return { blockedKey: 'workOrders.routeHistory.noCamera' };
  return { target: { deviceId, startAt: row.workWindow.from, endAt: row.workWindow.to } };
}
