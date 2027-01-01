import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Columns3,
  RefreshCw,
  TriangleAlert,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';

import {
  AsyncState,
  DataPagination,
  DataTableFrame,
  DataToolbar,
  MetricStrip,
  MetricSummary,
  PageHeader,
  type MetricTone,
} from '@/components/command-center';
import { actionToast } from '@/components/ui/action-toast';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Label } from '@/components/ui/label';
import { SearchInput } from '@/components/ui/search-input';
import { Skeleton } from '@/components/ui/skeleton';
import type { TranslationKey } from '@/i18n/locales/th';
import { useLanguage } from '@/i18n/useLanguage';
import { apiErrorOf } from '@/lib/apiError';
import { queryErrorDescription } from '@/lib/queryErrorCopy';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import { EntraBulkCreateDialog } from './components/EntraBulkCreateDialog';
import { EntraDirectoryTable } from './components/EntraDirectoryTable';
import { UserFormDialog } from './components/UserFormDialog';
import { BULK_MAX } from './entraBulk';
import {
  conflictReasonKey,
  directoryColumns,
  entraDirectoryRows,
  entraSyncCounts,
  filterDirectoryRows,
  paginateDirectory,
  plannedWrites,
  DIRECTORY_COLUMNS,
  type EntraDirectoryRow,
  type EntraSyncCounts,
} from './entraSync';
import { userFormFromEntra, type UserFormValues } from './userForm';
import { usersApi, type EntraSyncResult } from './users.api';
import './entra.css';

const PAGE_SIZE = BULK_MAX;

const METRICS: ReadonlyArray<{
  key: keyof EntraSyncCounts;
  labelKey: TranslationKey;
  icon: typeof Users;
  tone: MetricTone;
}> = [
  { key: 'entraTotal', labelKey: 'users.entraSync.counts.entraTotal', icon: Users, tone: 'neutral' },
  { key: 'unchanged', labelKey: 'users.entraSync.counts.unchanged', icon: UserCheck, tone: 'success' },
  {
    key: 'missingInSystem',
    labelKey: 'users.entraSync.counts.missingInSystem',
    icon: UserPlus,
    tone: 'info',
  },
  { key: 'conflicts', labelKey: 'users.entraSync.counts.conflicts', icon: TriangleAlert, tone: 'warning' },
];

export function EntraUsersPage() {
  const { t } = useLanguage();
  const isSuperAdmin = useAuthStore((state) => state.user?.roleCode === 'SUPER_ADMIN');
  const qc = useQueryClient();
  const { ask, dialog: confirmDialog } = useConfirm();

  const [matchByUsername, setMatchByUsername] = useState(false);
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [term, setTerm] = useState('');
  const [page, setPage] = useState(1);
  const [allFields, setAllFields] = useState(false);
  const showAllFields = isSuperAdmin && allFields;
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [bulkRows, setBulkRows] = useState<EntraDirectoryRow[] | null>(null);
  const [creating, setCreating] = useState<UserFormValues | null>(null);
  const [applied, setApplied] = useState<EntraSyncResult | null>(null);
  const [error, setError] = useState<{ titleKey: TranslationKey; message: string } | null>(null);

  const directory = useQuery({
    queryKey: ['users', 'entra-directory', { matchByUsername }],
    queryFn: () =>
      matchByUsername
        ? usersApi.syncEntra({ dryRun: true, matchByUsername: true })
        : usersApi.entraDirectory(),
    staleTime: 60_000,
  });

  const link = useMutation({
    mutationFn: ({ userId, oid }: { userId: string; username: string; oid: string }) =>
      usersApi.update(userId, { azureObjectId: oid, ssoEnabled: true }),
    onSuccess: (_row, { username }) => {
      setError(null);
      void qc.invalidateQueries({ queryKey: ['users'] });
      actionToast.success(
        t('users.entraSync.linkSucceeded'),
        t('users.entraSync.linkSucceededBody', { username }),
      );
    },
    onError: (linkError) => {
      const { message } = apiErrorOf(linkError, t);
      setError({ titleKey: 'users.entraSync.linkFailed', message });
      actionToast.error(t('users.entraSync.linkFailed'), message);
    },
  });

  const apply = useMutation({
    mutationFn: () => usersApi.syncEntra({ dryRun: false, matchByUsername }),
    onSuccess: (result) => {
      setError(null);
      setApplied(result);
      void qc.invalidateQueries({ queryKey: ['users'] });
      actionToast.success(
        t('users.entraSync.appliedTitle'),
        t('users.entraSync.appliedSummary', {
          applied: result.applied,
          unchanged: result.unchanged,
        }),
      );
    },
    onError: (applyError) => {
      const { message } = apiErrorOf(applyError, t);
      setError({ titleKey: 'users.entraSync.applyFailed', message });
      actionToast.error(t('users.entraSync.applyFailed'), message);
    },
  });

  const result = directory.data;
  const counts = result ? entraSyncCounts(result) : null;
  const writes = result ? plannedWrites(result).length : 0;
  const allRows = result ? entraDirectoryRows(result) : [];
  const shown = onlyMissing ? allRows.filter((row) => row.status === 'missing') : allRows;
  const filtered = filterDirectoryRows(shown, term);
  const view = paginateDirectory(filtered, page, PAGE_SIZE);
  const selectedRows = allRows.filter((row) => selected.has(row.id) && row.status === 'missing');
  const applySkipped = applied?.conflicts.filter((c) => c.reason === 'emailTakenOnApply') ?? [];

  const toggleRows = (rows: EntraDirectoryRow[], checked: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const row of rows) {
        if (checked) next.add(row.id);
        else next.delete(row.id);
      }
      return next;
    });

  const asyncCopy = {
    loadingLabel: t('users.entraSync.loading'),
    emptyTitle: t('users.entraSync.empty'),
    emptyDescription: t('users.entraSync.emptyHint'),
    filteredEmptyTitle: t('users.entraSync.filteredEmpty'),
    filteredEmptyDescription: t('users.entraSync.filteredEmptyHint'),
    errorTitle: t('users.entraSync.loadFailed'),
    errorDescription: queryErrorDescription(directory.error, t),
    retryLabel: t('common.retry'),
  };

  const confirmApply = () =>
    ask({
      title: t('users.entraSync.applyConfirmTitle'),
      description: t('users.entraSync.applyConfirmBody', { count: writes }),
      confirmLabel: t('users.entraSync.applyConfirmLabel', { count: writes }),
      onConfirm: () => apply.mutate(),
    });

  const toolbar = (
    <>
      <DataToolbar className="entra-filters" label={t('users.entraSync.toolbar')}>
        <SearchInput
          value={term}
          onChange={(event) => {
            setTerm(event.target.value);
            setPage(1);
          }}
          aria-label={t('users.entraSync.search')}
          placeholder={t('users.entraSync.searchPlaceholder')}
        />
        <div className="flex items-center gap-2">
          <Checkbox
            id="entra-only-missing"
            checked={onlyMissing}
            onCheckedChange={(next) => {
              setOnlyMissing(next === true);
              setPage(1);
            }}
          />
          <Label htmlFor="entra-only-missing" className="flex min-h-11 cursor-pointer items-center">
            {t('users.entraSync.onlyMissing')}
          </Label>
        </div>
        <div className="flex items-center gap-2">
          <Checkbox
            id="entra-match-username"
            checked={matchByUsername}
            onCheckedChange={(next) => {
              setMatchByUsername(next === true);
              setApplied(null);
            }}
            disabled={apply.isPending}
          />
          <Label htmlFor="entra-match-username" className="flex min-h-11 cursor-pointer items-center">
            {t('users.entraSync.matchByUsername')}
          </Label>
        </div>
        {isSuperAdmin ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => setAllFields((prev) => !prev)}
            aria-pressed={showAllFields}
            className="aria-pressed:bg-accent"
          >
            <Columns3 aria-hidden="true" />
            {showAllFields
              ? t('users.entraSync.coreFields')
              : t('users.entraSync.allFields', { count: DIRECTORY_COLUMNS.length })}
          </Button>
        ) : null}
      </DataToolbar>

      {matchByUsername ? (
        <p className="mt-2 max-w-[80ch] text-caption text-muted-foreground">
          {t('users.entraSync.matchByUsernameHint')}
        </p>
      ) : null}

      <DataToolbar
        label={t('users.entraSync.selectionToolbar')}
        className={cn(
          'entra-selection -mx-3 -mb-3 mt-3 border-t border-border px-3 py-2 transition-colors motion-reduce:transition-none sm:-mx-4 sm:px-4',
          selectedRows.length > 0 && 'bg-accent',
        )}
      >
        <p aria-live="polite" className={cn('text-control tabular-nums', selectedRows.length ? 'font-medium' : 'text-muted-foreground')}>
          {t('users.entraSync.bulk.selectedCount', { count: selectedRows.length })}
        </p>
        {selectedRows.length > BULK_MAX ? (
          <p className="w-full text-caption text-destructive">
            {t('users.entraSync.bulk.tooMany', { max: BULK_MAX })}
          </p>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          disabled={selectedRows.length === 0}
          onClick={() => setSelected(new Set())}
        >
          {t('users.entraSync.bulk.clearSelection')}
        </Button>
        <Button
          type="button"
          variant={selectedRows.length > 0 ? 'default' : 'outline'}
          disabled={selectedRows.length === 0 || selectedRows.length > BULK_MAX}
          onClick={() => setBulkRows(selectedRows)}
          className="sm:ml-auto"
        >
          <UserPlus aria-hidden="true" />
          {t('users.entraSync.bulk.open', { count: selectedRows.length })}
        </Button>
      </DataToolbar>
    </>
  );

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-[1600px] flex-col gap-4">
      <PageHeader
        title={t('users.entraSync.title')}
        description={t('users.entraSync.description')}
        actions={
          <Button
            type="button"
            variant="outline"
            onClick={confirmApply}
            disabled={writes === 0 || apply.isPending}
            title={writes === 0 ? t('users.entraSync.noChanges') : undefined}
            className="disabled:pointer-events-auto disabled:hover:bg-card"
          >
            <RefreshCw
              aria-hidden="true"
              className={apply.isPending ? 'animate-spin motion-reduce:animate-none' : undefined}
            />
            {t('users.entraSync.apply', { count: writes })}
          </Button>
        }
      />

      <MetricStrip label={t('users.entraSync.counts.label')} className="md:grid-cols-4">
        {METRICS.map(({ key, labelKey, icon: Icon, tone }) => (
          <MetricSummary
            key={key}
            label={t(labelKey)}
            tone={counts && counts[key] > 0 ? tone : 'neutral'}
            icon={<Icon aria-hidden="true" />}
            value={
              counts ? counts[key] : directory.isPending ? <Skeleton className="h-7 w-12" /> : '—'
            }
          />
        ))}
      </MetricStrip>

      {error ? (
        <Alert variant="destructive" feedbackScope="page">
          <TriangleAlert aria-hidden="true" />
          <div>
            <AlertTitle>{t(error.titleKey)}</AlertTitle>
            <AlertDescription>{error.message}</AlertDescription>
          </div>
        </Alert>
      ) : null}

      {applied ? (
        <Alert variant="success" feedbackScope="page">
          <CheckCircle2 aria-hidden="true" />
          <div>
            <AlertTitle>{t('users.entraSync.appliedTitle')}</AlertTitle>
            <AlertDescription>
              <p>
                {t('users.entraSync.appliedSummary', {
                  applied: applied.applied,
                  unchanged: applied.unchanged,
                })}
              </p>
              {applySkipped.length > 0 ? (
                <>
                  <p>{t('users.entraSync.appliedSkipped', { count: applySkipped.length })}</p>
                  <ul className="list-disc pl-5">
                    {applySkipped.map((conflict) => (
                      <li key={conflict.upn}>
                        {conflict.upn} · {t(conflictReasonKey(conflict.reason))}
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
            </AlertDescription>
          </div>
        </Alert>
      ) : null}

      <DataTableFrame
        className="entra-directory"
        scrollKey={`${onlyMissing}|${term}|${view.page}`}
        toolbar={toolbar}
        stickyEnd={showAllFields}
        viewportClassName="[@media(pointer:fine)_and_(min-width:72rem)]:max-h-[clamp(22rem,calc(100dvh-26.75rem),54rem)]"
        label={t('users.entraSync.tableCaption')}
        footer={
          result && filtered.length > 0 ? (
            <>
              <p aria-live="polite">
                {t('users.entraSync.summary', { from: view.from, to: view.to, total: view.total })}
              </p>
              {view.pageCount > 1 ? (
                <DataPagination
                  page={view.page}
                  pageCount={view.pageCount}
                  label={t('users.entraSync.tableCaption')}
                  onPageChange={setPage}
                />
              ) : null}
            </>
          ) : undefined
        }
      >
        {directory.isPending ? (
          <AsyncState state="loading" {...asyncCopy} />
        ) : directory.isError ? (
          <AsyncState state="error" {...asyncCopy} onRetry={() => void directory.refetch()} />
        ) : allRows.length === 0 ? (
          <AsyncState state="empty" {...asyncCopy} />
        ) : filtered.length === 0 ? (
          <AsyncState state="filtered-empty" {...asyncCopy} />
        ) : (
          <EntraDirectoryTable
            rows={view.rows}
            columns={directoryColumns(showAllFields)}
            wide={showAllFields}
            selected={selected}
            onToggle={(row) => toggleRows([row], !selected.has(row.id))}
            onTogglePage={toggleRows}
            onCreate={(row) =>
              setCreating(
                userFormFromEntra({
                  upn: row.userPrincipalName,
                  displayName: row.displayName,
                  givenName: row.givenName,
                  surname: row.surname,
                  mobilePhone: row.mobilePhone,
                  businessPhones: row.businessPhones,
                  employeeId: row.employeeId,
                  mail: row.mail,
                  oid: row.id,
                }),
              )
            }
            onLink={(row) => {
              if (!row.linkTo) return;
              link.mutate({ userId: row.linkTo.userId, username: row.linkTo.username, oid: row.id });
            }}
            linkPendingUserId={(link.isPending && link.variables?.userId) || null}
          />
        )}
      </DataTableFrame>

      {bulkRows ? (
        <EntraBulkCreateDialog
          rows={bulkRows}
          onClose={() => {
            setBulkRows(null);
            setSelected(new Set());
          }}
        />
      ) : null}

      {creating ? <UserFormDialog prefill={creating} onClose={() => setCreating(null)} /> : null}

      {confirmDialog}
    </div>
  );
}
