import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Clock3, Eye, Route, Search, Video } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import {
  AsyncState,
  DataPagination,
  DataTableFrame,
  DataToolbar,
  PageHeader,
  StatusBadge,
  ToolButton,
} from '@/components/command-center';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { historyApi } from '@/features/tracking-history/history.api';
import { latestRouteHref } from '@/features/tracking-history/historyRange';
import type { TranslationKey } from '@/i18n/locales/th';
import { useLanguage } from '@/i18n/useLanguage';
import { deviceIdSchema } from '@/lib/deviceIdentity';
import { queryErrorDescription } from '@/lib/queryErrorCopy';
import { formatTime } from '@/lib/time';
import { usePermission } from '@/lib/usePermission';
import { useAppNavigate } from '@/lib/useAppNavigate';
import { WorkOrderCameraList } from './WorkOrderCameraList';
import { WorkOrderDetailDialog } from './WorkOrderDetailDialog';
import { workOrdersApi, workOrderCameraStatusSchema, workOrderStatusSchema, type WorkOrderRow, type WorkOrderStatus } from './workOrders.api';
import { CAMERA_STATUS_FALLBACK_MS, useWorkOrderLiveRefresh } from './useWorkOrderLiveRefresh';
import { useWorkOrderLiveWatch } from './useWorkOrderLiveWatch';
import { routeHistoryOf, workOrderStatusView, workWindowText } from './workOrderView';

const PAGE_SIZE = 20;

const TABS: { value: string; labelKey: TranslationKey }[] = [
  { value: '', labelKey: 'workOrders.tab.all' },
  { value: '6', labelKey: 'workOrders.status.planned' },
  { value: '1', labelKey: 'workOrders.status.open' },
  { value: '2', labelKey: 'workOrders.status.closed' },
  { value: '3', labelKey: 'workOrders.status.cancelled' },
];

function parseStatus(value: string | null): WorkOrderStatus | undefined {
  const parsed = workOrderStatusSchema.safeParse(Number(value));
  return parsed.success && String(parsed.data) === value ? parsed.data : undefined;
}

export function WorkOrdersPage() {
  const { t, language } = useLanguage();
  const canWatchLive = usePermission('streaming:view-live');
  const canViewRouteHistory = usePermission('tracking:history');
  const navigate = useAppNavigate();
  const [routingId, setRoutingId] = useState<string | null>(null);
  const openRouteHistory = async (row: WorkOrderRow) => {
    const link = routeHistoryOf(row);
    if (!('target' in link) || routingId) return;
    const { target } = link;
    setRoutingId(row.id);
    try {
      void navigate(await latestRouteHref(target,
        (from, to) => historyApi.lastFixAt(deviceIdSchema.parse(target.deviceId), from, to)));
    } finally {
      setRoutingId(null);
    }
  };
  const [openWorkOrder, setOpenWorkOrder] = useState<WorkOrderRow | null>(null);
  const returnFocusRef = useRef<HTMLButtonElement | null>(null);
  const openDetail = (row: WorkOrderRow, trigger: HTMLButtonElement) => {
    returnFocusRef.current = trigger;
    setOpenWorkOrder(row);
  };
  const [params, setParams] = useSearchParams();
  useWorkOrderLiveRefresh();
  const { onWatch, liveDialog } = useWorkOrderLiveWatch();

  const status = parseStatus(params.get('status'));
  const parsedCameraStatus = workOrderCameraStatusSchema.safeParse(params.get('cameraStatus'));
  const cameraStatus = parsedCameraStatus.success ? parsedCameraStatus.data : undefined;
  const q = (params.get('q') ?? '').trim();
  const [search, setSearch] = useState(q);
  const [seenQ, setSeenQ] = useState(q);
  if (q !== seenQ) {
    setSeenQ(q);
    if (search.trim() !== q) setSearch(q);
  }
  const filterKey = `${status ?? ''}|${cameraStatus ?? ''}|${q}`;
  const [pageState, setPageState] = useState({ key: filterKey, page: 1 });
  const page = pageState.key === filterKey ? pageState.page : 1;
  const setPage = (next: number) => setPageState({ key: filterKey, page: next });

  useEffect(() => {
    const handle = window.setTimeout(() => {
      const next = search.trim();
      if (next === q) return;
      setParams(
        (prev) => {
          const copy = new URLSearchParams(prev);
          if (next) copy.set('q', next);
          else copy.delete('q');
          return copy;
        },
        { replace: true },
      );
    }, 300);
    return () => window.clearTimeout(handle);
  }, [search, q, setParams]);

  const setStatus = (value: string) => {
    setParams((prev) => {
      const copy = new URLSearchParams(prev);
      if (value) copy.set('status', value);
      else copy.delete('status');
      return copy;
    });
  };

  const filters = {
    ...(status ? { status } : {}),
    ...(cameraStatus ? { cameraStatus } : {}),
    ...(q ? { q } : {}),
    page,
    pageSize: PAGE_SIZE,
  };
  const filtered = Boolean(status || cameraStatus || q);

  const query = useQuery({
    queryKey: ['work-orders', 'list', filters],
    queryFn: () => workOrdersApi.list(filters),
    placeholderData: keepPreviousData,
    refetchInterval: CAMERA_STATUS_FALLBACK_MS,
  });

  const rows = query.data?.data ?? [];
  const total = query.data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const beyondLastPage = Boolean(query.data) && !query.isPlaceholderData && page > pageCount;
  useEffect(() => {
    if (beyondLastPage) setPageState({ key: filterKey, page: pageCount });
  }, [beyondLastPage, filterKey, pageCount]);

  const fetchedAt = rows
    .flatMap((r) => r.cameras.map((c) => c.platformStatusFetchedAt))
    .filter((v): v is string => Boolean(v))
    .sort()
    .pop();

  const asyncCopy = {
    loadingLabel: t('common.loading'),
    emptyTitle: t('workOrders.empty'),
    filteredEmptyTitle: t('workOrders.filteredEmpty'),
    filteredEmptyDescription: t('workOrders.filteredEmptyHint'),
    errorTitle: t('common.loadFailed'),
    errorDescription: queryErrorDescription(query.error, t),
    retryLabel: t('common.retry'),
  };

  const toolbar = (
    <DataToolbar
      label={t('workOrders.toolbar')}
      className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_13rem] xl:grid-cols-[minmax(0,1fr)_13rem_auto]"
    >
      <div className="relative min-w-0 xl:max-w-sm">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          aria-label={t('workOrders.search')}
          placeholder={t('workOrders.searchPlaceholder')}
          className="min-h-11 pl-9"
        />
      </div>
      <div className="min-w-0">
        <Select
          aria-label={t('workOrders.cameraStatus')}
          value={cameraStatus ?? ''}
          onChange={(event) => {
            const value = event.target.value;
            setPageState({ key: filterKey, page: 1 });
            setParams((prev) => {
              const copy = new URLSearchParams(prev);
              if (value) copy.set('cameraStatus', value);
              else copy.delete('cameraStatus');
              return copy;
            });
          }}
        >
          <option value="">{t('workOrders.cameraStatus.all')}</option>
          <option value="online">{t('workOrders.camera.online')}</option>
          <option value="offline">{t('workOrders.camera.offline')}</option>
        </Select>
      </div>
      <Tabs
        value={status ? String(status) : ''}
        onValueChange={setStatus}
        className="min-w-0 sm:col-span-2 xl:col-span-1"
      >
        <TabsList aria-label={t('workOrders.tabs')} className="flex flex-wrap">
          {TABS.map((tab) => (
            <TabsTrigger key={tab.value || 'all'} value={tab.value} className="flex-auto">
              {t(tab.labelKey)}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
    </DataToolbar>
  );

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-[1600px] flex-col gap-3">
      <PageHeader
        title={t('workOrders.title')}
        description={t('workOrders.description')}
        actions={fetchedAt ? (
          <span className="flex items-center gap-1.5 text-caption tabular-nums text-muted-foreground">
            <Clock3 aria-hidden="true" className="size-4" />
            {t('workOrders.camera.fetchedAt', { time: formatTime(fetchedAt, language) })}
          </span>
        ) : null}
      />

      <DataTableFrame
        stickyEnd
        toolbar={toolbar}
        label={t('workOrders.tableCaption')}
        footer={
          <>
            <p aria-live="polite">
              {t('workOrders.summary', { shown: rows.length, total, page, pages: pageCount })}
            </p>
            {!query.isPending && !query.isError && total > 0 ? (
              <DataPagination
                page={page}
                pageCount={pageCount}
                label={t('workOrders.tableCaption')}
                onPageChange={setPage}
                disabled={query.isFetching}
              />
            ) : null}
          </>
        }
      >
        {query.isPending || beyondLastPage ? (
          <AsyncState state="loading" {...asyncCopy} />
        ) : query.isLoadingError ? (
          <AsyncState state="error" {...asyncCopy} onRetry={() => void query.refetch()} />
        ) : rows.length === 0 ? (
          <AsyncState state={filtered ? 'filtered-empty' : 'empty'} {...asyncCopy} />
        ) : (
          <Table className="max-xl:block xl:table-fixed [&_td]:align-top [&_td]:[overflow-wrap:anywhere] max-xl:[&_td]:h-auto max-xl:[&_td]:p-0 max-sm:[&_td.border-t]:pt-2 xl:[&_td]:px-3 xl:[&_td]:py-2 xl:[&_th]:px-3">
            <TableCaption className="sr-only">{t('workOrders.tableCaption')}</TableCaption>
            <TableHeader className="max-xl:sr-only [&_th]:bg-muted">
              <TableRow>
                <TableHead className="w-[18%]">{t('workOrders.column.workOrder')}</TableHead>
                <TableHead className="w-[14%]">{t('workOrders.column.refs')}</TableHead>
                <TableHead className="w-[13%]">{t('workOrders.column.status')}</TableHead>
                <TableHead className="w-[16%]">{t('workOrders.column.window')}</TableHead>
                <TableHead>{t('workOrders.column.team')}</TableHead>
                <TableHead className="w-[12%]">{t('workOrders.column.cameras')}</TableHead>
                <TableHead className="sticky right-0 z-20 w-36 whitespace-nowrap bg-muted text-right [@media(pointer:coarse)]:w-44">
                  {t('workOrders.column.tools')}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="max-xl:block">
              {rows.map((row) => {
                const view = workOrderStatusView(row.status);
                const window = workWindowText(row, language);
                const routeHistory = canViewRouteHistory ? routeHistoryOf(row) : null;
                return (
                  <TableRow
                    key={row.id}
                    className="group max-xl:grid max-xl:grid-cols-[minmax(0,1fr)_auto] max-xl:gap-x-2 max-xl:gap-y-1.5 max-xl:p-3 sm:max-xl:grid-cols-[minmax(0,1fr)_auto_23%_auto] sm:max-xl:gap-x-4 sm:max-xl:px-4"
                  >
                    <TableCell className="text-sm">
                      <button
                        type="button"
                        aria-haspopup="dialog"
                        onClick={(event) => openDetail(row, event.currentTarget)}
                        aria-label={t('workOrders.openRow', { no: row.workOrderNo })}
                        className="work-order-id rounded-sm text-left text-control font-semibold text-link underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {row.workOrderNo}
                      </button>
                      <span className="mt-1 block text-sm font-medium">{row.title}</span>
                    </TableCell>
                    <TableCell className="text-xs leading-5 text-muted-foreground max-xl:col-span-2 max-xl:flex max-xl:flex-wrap max-xl:gap-x-3">
                      {row.booking.externalJobNo ? (
                        <span className="block">
                          {t('workOrders.bookingNo', { no: row.booking.externalJobNo })}
                        </span>
                      ) : null}
                      {row.booking.doNo ? (
                        <span className="block">{t('workOrders.doNo', { no: row.booking.doNo })}</span>
                      ) : null}
                      {row.booking.shNo ? (
                        <span className="block">{t('workOrders.shNo', { no: row.booking.shNo })}</span>
                      ) : null}
                    </TableCell>
                    <TableCell className="max-xl:col-start-2 max-xl:row-start-1">
                      <div className="flex flex-col items-start gap-1 max-xl:items-end">
                        <StatusBadge tone={view.tone} className="rounded-md px-2 py-1 data-[tone=success]:bg-success/10 data-[tone=neutral]:bg-muted data-[tone=info]:bg-info/10 data-[tone=destructive]:bg-destructive/10">{t(view.labelKey)}</StatusBadge>
                        {row.needsReview ? (
                          <StatusBadge tone="warning">{t('workOrders.needsReview')}</StatusBadge>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="text-pretty text-control max-xl:col-span-2 max-xl:text-caption">{t(window.key, window.params)}</TableCell>
                    <TableCell className="text-sm max-xl:col-span-2 max-xl:flex max-xl:flex-wrap max-xl:items-baseline max-xl:gap-x-2">
                      {row.team?.name ?? (
                        <span className="text-muted-foreground">{t('workOrders.noTeam')}</span>
                      )}
                      {row.leader ? (
                        <span className="block text-xs text-muted-foreground">
                          {t('workOrders.leader', { name: row.leader.name })}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell className="max-sm:border-t max-sm:border-border sm:max-xl:row-span-4 sm:max-xl:row-start-1 sm:max-xl:col-start-3">
                      <WorkOrderCameraList cameras={row.cameras} />
                    </TableCell>
                    <TableCell className="sticky right-0 z-10 whitespace-nowrap text-right transition-colors motion-reduce:transition-none max-xl:static max-sm:border-t max-sm:border-border sm:max-xl:row-span-4 sm:max-xl:row-start-1 sm:max-xl:col-start-4 xl:bg-card xl:group-hover:bg-muted">
                      <div className="flex items-start justify-end gap-1">
                        {canWatchLive && row.cameras.length > 0 ? (
                          <div className="flex flex-col gap-1">
                            {row.cameras.map((camera) => {
                              const watchable = camera.deviceId && camera.deviceCode && camera.platformState === 'online'
                                ? { ...camera, deviceCode: camera.deviceCode } : null;
                              return <ToolButton
                                key={camera.deviceRef}
                                type="button"
                                tone="view"
                                className="disabled:text-muted-foreground [@media(pointer:fine)]:my-1"
                                aria-haspopup="dialog"
                                aria-label={t('workOrders.camera.watch', { camera: camera.deviceCode ?? camera.deviceRef })}
                                title={t('workOrders.camera.watch', { camera: camera.deviceCode ?? camera.deviceRef })}
                                disabled={!watchable}
                                onClick={watchable ? (event) => onWatch(watchable, event.currentTarget, row) : undefined}
                              >
                                <Video aria-hidden="true" />
                              </ToolButton>;
                            })}
                          </div>
                        ) : null}
                        {routeHistory ? (
                          <ToolButton type="button" tone="view" className="disabled:text-muted-foreground [@media(pointer:fine)]:mt-1"
                            aria-label={t('workOrders.routeHistory', { no: row.workOrderNo })}
                            title={'target' in routeHistory
                              ? t('workOrders.routeHistory', { no: row.workOrderNo })
                              : t(routeHistory.blockedKey)}
                            disabled={!('target' in routeHistory) || routingId === row.id}
                            aria-busy={routingId === row.id || undefined}
                            onClick={() => void openRouteHistory(row)}>
                            <Route aria-hidden="true" />
                          </ToolButton>
                        ) : null}
                        <ToolButton type="button" tone="view" aria-haspopup="dialog" className="[@media(pointer:fine)]:mt-1"
                          aria-label={t('workOrders.viewDetail', { no: row.workOrderNo })}
                          title={t('workOrders.viewDetail', { no: row.workOrderNo })}
                          onClick={(event) => openDetail(row, event.currentTarget)}>
                          <Eye aria-hidden="true" />
                        </ToolButton>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </DataTableFrame>
      <WorkOrderDetailDialog workOrder={openWorkOrder} onClose={() => setOpenWorkOrder(null)} returnFocusRef={returnFocusRef} onWatch={onWatch} />
      {liveDialog}
    </div>
  );
}
