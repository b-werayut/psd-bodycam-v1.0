import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Copy, Eraser, Search } from 'lucide-react';

import {
  AsyncState,
  DataPagination,
  DataTableFrame,
  DataToolbar,
  OptionsLoadError,
  PageHeader,
  StatusBadge,
  ToolButton,
} from '@/components/command-center';
import { actionToast } from '@/components/ui/action-toast';
import {
  DateRangePicker,
  dateRangeFromStrings,
  dateRangeToStrings,
} from '@/components/ui/calendar-range-select';
import { Button } from '@/components/ui/button';
import { FieldError } from '@/components/ui/field';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { SearchSelect } from '@/components/ui/search-select';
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
import { useLanguage } from '@/i18n/useLanguage';
import { queryErrorDescription } from '@/lib/queryErrorCopy';
import { dayBoundsBangkok, formatDateTime } from '@/lib/time';
import { AUDIT_RESULT, auditApi } from './audit.api';
import './audit.css';

const PAGE_SIZE = 50;

function bangkokBound(date: string, edge: 'from' | 'to'): string | undefined {
  return date ? dayBoundsBangkok(date)[edge] : undefined;
}

export function AuditLogsPage() {
  const { t, language } = useLanguage();
  const searchInput = useRef<HTMLInputElement>(null);
  const [resetKey, setResetKey] = useState(0);
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [action, setAction] = useState('');
  const [result, setResult] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      const next = search.trim();
      if (next !== q) {
        setPage(1);
        setQ(next);
      }
    }, 300);
    return () => window.clearTimeout(handle);
  }, [search, q]);

  const filters = {
    page,
    pageSize: PAGE_SIZE,
    search: q || undefined,
    action: action || undefined,
    result: result ? Number(result) : undefined,
    from: bangkokBound(dateFrom, 'from'),
    to: bangkokBound(dateTo, 'to'),
  };
  const filtered = Boolean(q || action || result || dateFrom || dateTo);

  const query = useQuery({
    queryKey: ['audit-logs', 'list', filters],
    queryFn: () => auditApi.list(filters),
  });
  const actions = useQuery({ queryKey: ['audit-logs', 'actions'], queryFn: auditApi.actions });

  const rows = query.data?.data ?? [];
  const total = query.data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const copyCorrelation = async (id: string) => {
    try {
      await navigator.clipboard.writeText(id);
      actionToast.success(t('audit.copiedToast'), id);
    } catch {
      actionToast.error(t('audit.copyFailedToast'), id);
    }
  };

  const asyncCopy = {
    loadingLabel: t('common.loading'),
    emptyTitle: t('audit.empty'),
    filteredEmptyTitle: t('audit.filteredEmpty'),
    filteredEmptyDescription: t('audit.filteredEmptyHint'),
    errorTitle: t('common.loadFailed'),
    errorDescription: queryErrorDescription(query.error, t),
    retryLabel: t('common.retry'),
  };

  const clearFilters = () => {
    setSearch('');
    setQ('');
    setAction('');
    setResult('');
    setDateFrom('');
    setDateTo('');
    setPage(1);
    setResetKey((key) => key + 1);
    searchInput.current?.focus();
  };

  const toolbar = (
    <DataToolbar label={t('audit.toolbar')} className="audit-filters">
      <div className="audit-search min-w-0">
        <Label htmlFor="audit-search">{t('audit.search')}</Label>
        <div className="relative">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            ref={searchInput}
            id="audit-search"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t('audit.searchPlaceholder')}
            className="pl-9"
          />
        </div>
      </div>
      <div className="audit-action-filter min-w-0" title={action || undefined}>
        <Label htmlFor="audit-action">{t('audit.filter.action')}</Label>
        <SearchSelect
          key={resetKey}
          id="audit-action"
          value={action}
          onChange={(next) => {
            setAction(next);
            setPage(1);
          }}
          options={(actions.data ?? []).map((a) => ({ value: a, label: a }))}
          placeholder={t('audit.filter.allActions')}
          emptyText={t('common.pickerNotFound')}
          clearLabel={t('common.pickerClear')}
          wrapOptions
        />
        {actions.isLoadingError ? (
          <FieldError><OptionsLoadError onRetry={() => void actions.refetch()} /></FieldError>
        ) : null}
      </div>
      <div className="min-w-0">
        <Label htmlFor="audit-result">{t('audit.filter.result')}</Label>
        <Select
          id="audit-result"
          value={result}
          onChange={(event) => {
            setResult(event.target.value);
            setPage(1);
          }}
        >
          <option value="">{t('audit.filter.allResults')}</option>
          <option value={String(AUDIT_RESULT.SUCCESS)}>{t('audit.result.success')}</option>
          <option value={String(AUDIT_RESULT.FAILURE)}>{t('audit.result.failure')}</option>
        </Select>
      </div>
      <div className="audit-dates min-w-0">
        <span>{t('audit.dateRange')}</span>
        <DateRangePicker
          value={dateRangeFromStrings(dateFrom, dateTo)}
          onChange={(range) => {
            const next = dateRangeToStrings(range);
            setDateFrom(next.dateFrom);
            setDateTo(next.dateTo);
            setPage(1);
          }}
          className="min-w-0 px-3 sm:w-full sm:min-w-0"
          language={language}
          ariaLabel={t('common.dateRange.label')}
          placeholder={t('common.dateRange.placeholder')}
          selectEndLabel={t('common.dateRange.selectEnd')}
          clearLabel={t('common.dateRange.clear')}
        />
      </div>
      <Button
        type="button"
        variant="ghost"
        aria-label={t('audit.clearFilters')}
        title={t('audit.clearFilters')}
        className="audit-reset gap-1.5 px-2.5 text-link"
        onClick={clearFilters}
      >
        <Eraser aria-hidden="true" />
        <span>{t('audit.clearFilters')}</span>
      </Button>
    </DataToolbar>
  );

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-[1600px] flex-col gap-3">
      <PageHeader title={t('audit.title')} description={t('audit.description')} />

      <DataTableFrame
        className="audit-directory"
        toolbar={toolbar}
        viewportClassName="[@media(pointer:fine)_and_(min-width:84rem)]:max-h-[clamp(22rem,calc(100dvh-19rem),58rem)]"
        label={t('audit.tableCaption')}
        footer={query.data && !query.isError ? (
          <>
            <p aria-live="polite">
              {t('audit.summary', { shown: rows.length, total, page, pages: pageCount })}
            </p>
            {pageCount > 1 ? (
              <DataPagination
                page={page}
                pageCount={pageCount}
                label={t('audit.tableCaption')}
                onPageChange={setPage}
                disabled={query.isFetching}
              />
            ) : null}
          </>
        ) : undefined}
      >
        {query.isPending ? (
          <AsyncState state="loading" {...asyncCopy} />
        ) : query.isError ? (
          <AsyncState state="error" {...asyncCopy} onRetry={() => void query.refetch()} />
        ) : rows.length === 0 ? (
          <AsyncState state={filtered ? 'filtered-empty' : 'empty'} {...asyncCopy} />
        ) : (
          <Table className="audit-table table-fixed">
            <TableCaption className="sr-only">{t('audit.tableCaption')}</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead className="audit-occurredAt">{t('audit.column.occurredAt')}</TableHead>
                <TableHead className="audit-actor">{t('audit.column.actor')}</TableHead>
                <TableHead className="audit-action">{t('audit.column.action')}</TableHead>
                <TableHead className="audit-request">{t('audit.column.request')}</TableHead>
                <TableHead className="audit-result">{t('audit.column.result')}</TableHead>
                <TableHead className="audit-ip">{t('audit.column.ip')}</TableHead>
                <TableHead className="audit-correlationId">{t('audit.column.correlationId')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map(({ correlationId, ...log }) => (
                <TableRow key={log.id}>
                  <TableCell className="audit-occurredAt nwl-mono text-caption">
                    <time dateTime={log.occurredAt}>{formatDateTime(log.occurredAt, language, { seconds: true })}</time>
                  </TableCell>
                  <TableCell className="audit-actor font-medium">
                    {log.actorUsername ?? (
                      <span className="text-muted-foreground">{t('audit.unknownActor')}</span>
                    )}
                    {log.actorRole ? (
                      <span className="block text-caption font-normal text-muted-foreground">{log.actorRole}</span>
                    ) : null}
                  </TableCell>
                  <TableCell className="audit-action font-semibold text-ink">
                    {log.action}
                    {log.resourceType ? (
                      <span className="block text-xs font-normal text-muted-foreground">
                        {log.resourceType}
                        {log.resourceId ? ` #${log.resourceId}` : ''}
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className="audit-request nwl-mono text-caption text-muted-foreground">
                    {log.httpMethod ? <span className="block font-semibold text-foreground">{log.httpMethod} </span> : null}
                    {log.requestPath ?? '—'}
                  </TableCell>
                  <TableCell className="audit-result">
                    <StatusBadge
                      className="rounded-md px-2 py-1 data-[tone=success]:bg-success/10 data-[tone=destructive]:bg-destructive/10"
                      tone={log.result === AUDIT_RESULT.SUCCESS ? 'success' : 'destructive'}
                    >
                      {t(
                        log.result === AUDIT_RESULT.SUCCESS
                          ? 'audit.result.success'
                          : 'audit.result.failure',
                      )}
                    </StatusBadge>
                  </TableCell>
                  <TableCell className="audit-ip nwl-mono text-caption" data-label={t('audit.column.ip')}>{log.ip ?? '—'}</TableCell>
                  <TableCell className="audit-correlationId" data-label={t('audit.column.correlationId')}>
                    {correlationId ? (
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="nwl-mono min-w-0 select-all text-caption text-muted-foreground">{correlationId}</span>
                        <ToolButton
                          type="button"
                          className="shrink-0"
                          tone="neutral"
                          aria-label={t('audit.copyCorrelation', { id: correlationId })}
                          title={t('audit.copyCorrelation', { id: correlationId })}
                          onClick={() => void copyCorrelation(correlationId)}
                        >
                          <Copy aria-hidden="true" />
                        </ToolButton>
                      </div>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </DataTableFrame>
    </div>
  );
}
