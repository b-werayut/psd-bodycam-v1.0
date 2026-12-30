import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, Search, Video } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import {
  AsyncState,
  DataPagination,
  DataTableFrame,
  DataToolbar,
  PageHeader,
  StatusBadge,
  StatusStrip,
} from '@/components/command-center';
import { DeviceStateBadge } from '@/components/status/DeviceStateBadge';
import { actionToast } from '@/components/ui/action-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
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
import { LiveStreamDialog } from '@/features/streaming/components/LiveStreamDialog';
import { positionAge } from '@/features/tracking/positionAge';
import { WorkOrderLiveCameraLocation } from '@/features/work-orders/WorkOrderLiveCameraLocation';
import type { TranslationKey } from '@/i18n/locales/th';
import { useLanguage } from '@/i18n/useLanguage';
import { apiErrorOf } from '@/lib/apiError';
import { queryErrorDescription } from '@/lib/queryErrorCopy';
import { formatDateTime } from '@/lib/time';
import { useNow } from '@/lib/useNow';
import { usePermission } from '@/lib/usePermission';
import { cn } from '@/lib/utils';
import { useRealtime } from '@/providers/RealtimeProvider';
import { devicesApi, type DeviceRow, type DeviceSyncResult } from './devices.api';
import { shouldToastAutoSync, syncSummary, syncTone } from './deviceSync';
import {
  DEVICE_TABS,
  filterDevices,
  parseDeviceTab,
  statusNote,
  tabCounts,
  watchBlock,
  type DeviceTab,
  type WatchBlock,
} from './deviceList';
import './devices.css';

const PAGE_SIZE = 50;
const REFRESH_MS = 60_000;
const AGE_TICK_MS = 30_000;
const STATUS_HINT_DEBOUNCE_MS = 800;
const SEARCH_URL_DEBOUNCE_MS = 300;
export const DEVICES_KEY = ['devices', 'all'] as const;

const TAB_LABEL: Record<DeviceTab, TranslationKey> = {
  all: 'devices.tab.all',
  online: 'devices.tab.online',
  offline: 'devices.tab.offline',
  unknown: 'devices.tab.unknown',
  missing: 'devices.tab.missing',
};

const TAB_EMPTY: Record<Exclude<DeviceTab, 'all'>, TranslationKey> = {
  online: 'devices.tabEmpty.online',
  offline: 'devices.tabEmpty.offline',
  unknown: 'devices.tabEmpty.unknown',
  missing: 'devices.tabEmpty.missing',
};

const WATCH_BLOCKED: Record<WatchBlock, TranslationKey> = {
  offline: 'devices.watchBlocked.offline',
  unknown: 'devices.watchBlocked.unknown',
  retired: 'devices.watchBlocked.retired',
};

const LIFECYCLE: Readonly<Record<number, { key: TranslationKey; tone: 'neutral' | 'warning' }>> = {
  2: { key: 'devices.status.inactive', tone: 'neutral' },
  3: { key: 'devices.status.maintenance', tone: 'warning' },
  4: { key: 'devices.status.retired', tone: 'neutral' },
};

function useWatchDialog() {
  const [watching, setWatching] = useState<DeviceRow | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const open = watching !== null;
  useEffect(() => {
    if (open) return undefined;
    const trigger = triggerRef.current;
    if (!trigger) return undefined;
    triggerRef.current = null;
    const timer = window.setTimeout(() => {
      if (trigger.isConnected) trigger.focus();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open]);
  const watch = (row: DeviceRow, trigger: HTMLElement) => {
    triggerRef.current = trigger;
    setWatching(row);
  };
  return { watching, watch, close: () => setWatching(null) };
}

function useCameraStatusHints(): void {
  const { subscribe } = useRealtime();
  const queryClient = useQueryClient();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = undefined;
        void queryClient.invalidateQueries({ queryKey: DEVICES_KEY });
      }, STATUS_HINT_DEBOUNCE_MS);
    };
    const offTracking = subscribe('tracking:camera-status-changed', refresh);
    const offWorkOrders = subscribe('workorder:camera-status-changed', refresh);
    const offGps = subscribe('gps:batch', ({ points }) => {
      if (points.length > 0) refresh();
    });
    return () => {
      offTracking();
      offWorkOrders();
      offGps();
      clearTimeout(timer);
    };
  }, [subscribe, queryClient]);
}

export function DevicesPage() {
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const canSync = usePermission('org:manage');
  const canViewLive = usePermission('streaming:view-live');
  const [params, setParams] = useSearchParams();
  const tab = parseDeviceTab(params.get('status'));
  const q = (params.get('q') ?? '').trim();
  const [search, setSearch] = useState(q);
  const [seenQ, setSeenQ] = useState(q);
  if (q !== seenQ) {
    setSeenQ(q);
    if (search.trim() !== q) setSearch(q);
  }
  const filterKey = `${tab}|${search.trim()}`;
  const [pageState, setPageState] = useState({ key: filterKey, page: 1 });
  const page = pageState.key === filterKey ? pageState.page : 1;
  const setPage = (next: number) => setPageState({ key: filterKey, page: next });
  const { watching, watch, close } = useWatchDialog();
  const tick = useNow(AGE_TICK_MS);
  useCameraStatusHints();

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
    }, SEARCH_URL_DEBOUNCE_MS);
    return () => window.clearTimeout(handle);
  }, [search, q, setParams]);

  const query = useQuery({ queryKey: DEVICES_KEY, queryFn: devicesApi.all, refetchInterval: REFRESH_MS });

  const sync = useMutation<DeviceSyncResult, Error, { auto: boolean }>({
    mutationFn: () => devicesApi.sync(),
    onSuccess: (result, { auto }) => {
      if (auto && !shouldToastAutoSync(result)) return;
      const title = t('devices.sync.doneTitle', { n: result.vendorTotal });
      const description = syncSummary(result).map((part) => t(part.key, { n: part.n })).join(' · ');
      if (syncTone(result) === 'warning') actionToast.warning(title, description);
      else actionToast.success(title, description);
    },
    onError: (error, { auto }) => {
      const info = apiErrorOf(error, t);
      if (auto && info.code === 'DEVICE_SYNC_BUSY') return;
      if (info.code === 'DEVICE_SYNC_BUSY') actionToast.warning(t('devices.sync.busy'), info.message);
      else actionToast.error(t('devices.sync.failed'), info.message);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: DEVICES_KEY }),
  });
  const autoSynced = useRef(false);
  const { mutate: runSync } = sync;
  useEffect(() => {
    if (!canSync || autoSynced.current) return;
    autoSynced.current = true;
    runSync({ auto: true });
  }, [canSync, runSync]);

  const now = Math.max(tick, query.dataUpdatedAt);
  const all = useMemo(() => query.data ?? [], [query.data]);
  const counts = useMemo(() => tabCounts(all), [all]);
  const rows = useMemo(() => filterDevices(all, tab, search), [all, tab, search]);
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageRows = rows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const tabs = DEVICE_TABS.filter((item) => item !== 'missing' || counts.missing > 0 || tab === 'missing');

  const chooseTab = (value: string) => {
    const next = parseDeviceTab(value);
    setParams((prev) => {
      const copy = new URLSearchParams(prev);
      if (next === 'all') copy.delete('status');
      else copy.set('status', next);
      return copy;
    });
  };

  const clearSearch = () => {
    setSearch('');
    setParams(
      (prev) => {
        const copy = new URLSearchParams(prev);
        copy.delete('q');
        return copy;
      },
      { replace: true },
    );
  };

  const searching = search.trim() !== '';

  const asyncCopy = {
    loadingLabel: t('devices.loading'),
    emptyTitle: t('devices.empty'),
    emptyDescription: t(canSync ? 'devices.emptyHintSync' : 'devices.emptyHintAuto'),
    filteredEmptyTitle:
      searching || tab === 'all' ? t('devices.searchEmpty', { q: search.trim() }) : t(TAB_EMPTY[tab]),
    filteredEmptyDescription: t(searching ? 'devices.searchEmptyHint' : 'devices.tabEmptyHint'),
    filteredEmptyAction: searching ? (
      <Button type="button" variant="outline" className="min-h-11" onClick={clearSearch}>
        {t('devices.clearSearch')}
      </Button>
    ) : undefined,
    errorTitle: t('devices.loadFailed'),
    errorDescription: queryErrorDescription(query.error, t),
    retryLabel: t('common.retry'),
  };

  const toolbar = (
    <DataToolbar className="device-toolbar" label={t('devices.toolbar')}>
      <div className="relative min-w-0">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          aria-label={t('devices.search')}
          placeholder={t('devices.searchPlaceholder')}
          className="min-h-11 pl-9"
        />
      </div>
      <Tabs value={tab} onValueChange={chooseTab} className="min-w-0">
        <TabsList className="device-filters" aria-label={t('devices.tabs')}>
          {tabs.map((item) => (
            <TabsTrigger key={item} value={item} className="group gap-1.5">
              <span>{t(TAB_LABEL[item])}</span>{' '}
              {query.data ? (
                <span
                  className={cn(
                    'min-w-5 rounded-full px-1.5 text-center text-xs font-semibold tabular-nums',
                    item === 'missing'
                      ? 'bg-warning/15 text-warning-foreground'
                      : 'bg-card/60 text-muted-foreground group-data-[state=active]:bg-accent group-data-[state=active]:text-ink',
                  )}
                >
                  {counts[item]}
                </span>
              ) : null}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
    </DataToolbar>
  );

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-[1600px] flex-col gap-3">
      <PageHeader
        title={t('devices.title')}
        description={t('devices.description')}
        actions={
          canSync ? (
            <Button
              type="button"
              aria-disabled={sync.isPending || undefined}
              aria-busy={sync.isPending}
              onClick={() => {
                if (!sync.isPending) sync.mutate({ auto: false });
              }}
              className="min-h-11 gap-2 aria-disabled:cursor-progress"
            >
              <RefreshCw aria-hidden="true" className={cn('size-4', sync.isPending && 'motion-safe:animate-spin')} />
              {t(sync.isPending ? 'devices.sync.running' : 'devices.sync.button')}
            </Button>
          ) : undefined
        }
      />

      {query.isRefetchError ? <StatusStrip tone="warning">{t('devices.stale')}</StatusStrip> : null}

      <DataTableFrame
        className="device-directory"
        toolbar={toolbar}
        viewportClassName="[@media(pointer:fine)_and_(min-width:80rem)]:max-h-[clamp(22rem,calc(100dvh-17rem),58rem)]"
        label={t('devices.tableCaption')}
        footer={
          query.data ? (
            <>
              <p role="status" aria-atomic="true">
                {t('devices.summary', { shown: rows.length, total: all.length })}
              </p>
              {pageCount > 1 ? (
                <DataPagination
                  page={currentPage}
                  pageCount={pageCount}
                  label={t('devices.tableCaption')}
                  onPageChange={setPage}
                />
              ) : null}
            </>
          ) : undefined
        }
      >
        {query.isPending ? (
          <AsyncState state="loading" {...asyncCopy} />
        ) : query.isLoadingError ? (
          <AsyncState state="error" {...asyncCopy} onRetry={() => void query.refetch()} />
        ) : rows.length === 0 ? (
          <AsyncState state={all.length === 0 ? 'empty' : 'filtered-empty'} {...asyncCopy} />
        ) : (
          <Table className="device-table table-fixed">
            <TableCaption className="sr-only">{t('devices.tableCaption')}</TableCaption>
            <TableHeader className="[&_th]:bg-muted">
              <TableRow>
                <TableHead className="device-code">{t('devices.column.code')}</TableHead>
                <TableHead className="device-name">{t('devices.column.name')}</TableHead>
                <TableHead className="device-status">{t('devices.column.status')}</TableHead>
                {canSync ? <TableHead className="device-dss">{t('devices.column.dss')}</TableHead> : null}
                <TableHead className="device-gps">{t('devices.column.gps')}</TableHead>
                <TableHead className="device-model">{t('devices.column.model')}</TableHead>
                {canViewLive ? (
                  <TableHead className="device-live text-right">
                    {t('devices.column.tools')}
                  </TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {pageRows.map((row) => (
                <DeviceTableRow
                  key={row.id}
                  row={row}
                  canViewLive={canViewLive}
                  showDss={canSync}
                  now={now}
                  onWatch={(trigger) => watch(row, trigger)}
                />
              ))}
            </TableBody>
          </Table>
        )}
      </DataTableFrame>

      {watching ? (
        <LiveStreamDialog
          device={{ deviceCode: watching.deviceCode, deviceName: watching.name }}
          onClose={close}
          locationPanel={<WorkOrderLiveCameraLocation deviceId={watching.id} />}
        />
      ) : null}
    </div>
  );
}

function DeviceTableRow({
  row,
  canViewLive,
  showDss,
  now,
  onWatch,
}: {
  row: DeviceRow;
  canViewLive: boolean;
  showDss: boolean;
  now: number;
  onWatch: (trigger: HTMLElement) => void;
}) {
  const { t, language } = useLanguage();
  const lifecycle = LIFECYCLE[row.status];
  const note = statusNote(row, now);
  const noteAge = note?.kind === 'stale' ? positionAge(note.at, now) : null;
  const fix = row.lastFixAt ? positionAge(row.lastFixAt, now) : null;
  const blocked = watchBlock(row);
  const watchLabel = blocked
    ? t(WATCH_BLOCKED[blocked], { code: row.deviceCode })
    : t('devices.watch', { code: row.deviceCode });
  const name = row.name?.trim();

  return (
    <TableRow>
      <TableCell className="device-code">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="device-id nwl-mono text-control font-medium">{row.deviceCode}</span>
          {lifecycle ? <StatusBadge tone={lifecycle.tone}>{t(lifecycle.key)}</StatusBadge> : null}
        </div>
        {row.vendorDeviceId !== row.deviceCode ? (
          <span className="mt-0.5 block text-xs text-muted-foreground">
            {t('devices.vendorId', { id: row.vendorDeviceId })}
          </span>
        ) : null}
      </TableCell>
      <TableCell className="device-name font-semibold text-ink">
        {name && name !== row.deviceCode ? name : <span className="text-muted-foreground">—</span>}
      </TableCell>
      <TableCell className="device-status">
        <DeviceStateBadge state={row.platformState} />
        {noteAge ? (
          <span className="mt-0.5 block text-xs text-muted-foreground">
            {t('devices.checkedAt', { age: t(noteAge.key, { n: noteAge.n }) })}
          </span>
        ) : null}
        {note?.kind === 'fallback' ? (
          <span className="mt-0.5 block text-xs text-muted-foreground">{t('devices.statusFallback')}</span>
        ) : null}
      </TableCell>
      {showDss ? (
        <TableCell className="device-dss" data-label={t('devices.column.dss')}>
          {row.vendorMissingSince ? (
            <>
              <span className="font-medium text-warning-foreground">{t('devices.dss.missing')}</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                {t('devices.dss.since', { time: formatDateTime(row.vendorMissingSince, language) })}
              </span>
            </>
          ) : (
            <span>{t('devices.dss.found')}</span>
          )}
        </TableCell>
      ) : null}
      <TableCell className="device-gps" data-label={t('devices.column.gps')}>
        {fix && row.lastFixAt ? (
          <>
            <span className="block">{t(fix.key, { n: fix.n })}</span>
            <span className="block text-xs text-muted-foreground">{formatDateTime(row.lastFixAt, language)}</span>
          </>
        ) : (
          <span className="text-muted-foreground">{t('devices.noGps')}</span>
        )}
      </TableCell>
      <TableCell className="device-model" data-label={t('devices.column.model')}>
        {row.model || row.serialNo ? (
          <>
            {row.model ? <span className="block">{row.model}</span> : null}
            {row.serialNo ? <span className="nwl-mono block text-xs text-muted-foreground">{row.serialNo}</span> : null}
          </>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </TableCell>
      {canViewLive ? (
        <TableCell className="device-live text-right">
          <Button
            type="button"
            variant={blocked ? 'ghost' : 'outline'}
            size="sm"
            className="gap-1.5 border-border px-2.5 text-xs text-link aria-disabled:cursor-not-allowed aria-disabled:text-muted-foreground aria-disabled:hover:bg-transparent [@media(pointer:fine)]:min-h-8"
            aria-haspopup={blocked ? undefined : 'dialog'}
            aria-label={watchLabel}
            title={watchLabel}
            aria-disabled={blocked ? true : undefined}
            onClick={blocked ? undefined : (event) => onWatch(event.currentTarget)}
          >
            <Video aria-hidden="true" />
            {t('devices.column.tools')}
          </Button>
        </TableCell>
      ) : null}
    </TableRow>
  );
}
