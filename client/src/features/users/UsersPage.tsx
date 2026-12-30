import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, KeySquare, LockOpen, Pencil, Plus, Search, Smartphone, Trash2, UserCheck, UserX } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';

import {
  AsyncState,
  DataPagination,
  DataTableFrame,
  DataToolbar,
  PageHeader,
  RowActionItem,
  RowActionsMenu,
  StatusBadge,
  ToolButton,
  type StatusTone,
} from '@/components/command-center';
import { actionToast } from '@/components/ui/action-toast';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { TranslationKey } from '@/i18n/locales/th';
import { useLanguage } from '@/i18n/useLanguage';
import { apiErrorOf } from '@/lib/apiError';
import { queryErrorDescription } from '@/lib/queryErrorCopy';
import { formatDateTime } from '@/lib/time';
import { usePermission } from '@/lib/usePermission';
import { cn } from '@/lib/utils';
import { ActivationRequestsPanel } from './components/ActivationRequestsPanel';
import { MobileAccessBadges } from './components/MobileAccessBadges';
import { RolePermissionsPanel } from './components/RolePermissionsPanel';
import { SetupCodeDialog } from './components/SetupCodeDialog';
import { SetupCodeRequestsPanel, type SetupCodeTarget } from './components/SetupCodeRequestsPanel';
import { UserDevicesDialog } from './components/UserDevicesDialog';
import { useActivationRequests } from './activationQueries';
import { SETUP_CODE_REQUESTS_KEY, useSetupCodeRequests } from './setupCodeRequestQueries';
import { usersTabOf, USERS_TAB_PARAM, type UsersTab } from './usersTab';
import { UserFormDialog } from './components/UserFormDialog';
import { passwordSetupBadge } from './passwordSetup';
import { USER_STATUS, usersApi, type UserAccountType, type UserRow } from './users.api';
import { hasUsablePhone } from './userForm';
import { USERS_REFETCH_MS } from './userRefresh';
import './users.css';

const PAGE_SIZE = 50;
const ACCOUNT_FILTERS = ['all', 'mobile', 'web'] as const;

const STATUS_KEY: Record<number, TranslationKey> = {
  [USER_STATUS.ACTIVE]: 'users.status.active',
  [USER_STATUS.INACTIVE]: 'users.status.inactive',
  [USER_STATUS.LOCKED]: 'users.status.locked',
};
const STATUS_TONE: Record<number, StatusTone> = {
  [USER_STATUS.ACTIVE]: 'success',
  [USER_STATUS.INACTIVE]: 'neutral',
  [USER_STATUS.LOCKED]: 'destructive',
};

export function UsersPage() {
  const { t, language } = useLanguage();
  const canManage = usePermission('users:manage');
  const canReadRoles = usePermission('users:read');
  const canManageRoles = usePermission('roles:manage');
  const [params, setParams] = useSearchParams();
  const tabAccess = { canManage, canReadRoles };
  const tab = usersTabOf(params.get(USERS_TAB_PARAM), tabAccess);
  const setTab = (next: UsersTab) =>
    setParams(
      (prev) => {
        const updated = new URLSearchParams(prev);
        if (next === 'users') updated.delete(USERS_TAB_PARAM);
        else updated.set(USERS_TAB_PARAM, next);
        return updated;
      },
      { replace: true },
    );
  const activationRequests = useActivationRequests();
  const setupCodeRequests = useSetupCodeRequests();
  const qc = useQueryClient();
  const { ask, dialog: confirmDialog } = useConfirm();

  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [accountType, setAccountType] = useState<UserAccountType | 'all'>('all');
  const [editing, setEditing] = useState<UserRow | 'new' | null>(null);
  const [devicesOf, setDevicesOf] = useState<UserRow | null>(null);
  const [error, setError] = useState<{ titleKey: TranslationKey; message: string } | null>(null);
  const [issued, setIssued] = useState<{ code: string; expiresAt: string; username: string } | null>(null);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      const next = search.trim();
      setQ((prev) => {
        if (prev !== next) setPage(1);
        return next;
      });
    }, 300);
    return () => window.clearTimeout(handle);
  }, [search]);

  const query = useQuery({
    queryKey: ['users', 'list', { page, q, accountType }],
    queryFn: () => usersApi.list({
      page,
      pageSize: PAGE_SIZE,
      q: q || undefined,
      accountType: accountType === 'all' ? undefined : accountType,
    }),
    refetchInterval: tab === 'users' ? USERS_REFETCH_MS : false,
  });

  const setAccess = useMutation({
    mutationFn: ({ user, enabled }: { user: UserRow; enabled: boolean }) =>
      usersApi.setAccess(user.id, enabled),
    onSuccess: (_result, { user, enabled }) => {
      setError(null);
      void qc.invalidateQueries({ queryKey: ['users'] });
      actionToast.success(
        t(enabled ? 'users.restoredToast' : 'users.suspendedToast'),
        t('users.toastBody', { name: user.username }),
      );
    },
    onError: (accessError) => {
      const { message } = apiErrorOf(accessError, t);
      setError({ titleKey: 'users.accessFailed', message });
      actionToast.error(t('users.accessFailed'), message);
    },
  });

  const setSso = useMutation({
    mutationFn: ({ user, enabled }: { user: UserRow; enabled: boolean }) =>
      usersApi.update(user.id, { ssoEnabled: enabled }),
    onSuccess: async (saved, { user }) => {
      setError(null);
      await qc.cancelQueries({ queryKey: ['users', 'list'] });
      qc.setQueriesData<Awaited<ReturnType<typeof usersApi.list>>>({ queryKey: ['users', 'list'] }, (current) =>
        current && { ...current, data: current.data.map((row) => row.id === saved.id ? { ...row, ssoEnabled: saved.ssoEnabled } : row) },
      );
      void qc.invalidateQueries({ queryKey: ['users'] });
      actionToast.success(t(saved.ssoEnabled ? 'users.sso.enabledToast' : 'users.sso.disabledToast'), t('users.toastBody', { name: user.username }));
    },
    onError: (ssoError) => {
      const { message } = apiErrorOf(ssoError, t);
      setError({ titleKey: 'users.sso.failed', message });
      actionToast.error(t('users.sso.failed'), message);
    },
  });

  const remove = useMutation({
    mutationFn: (user: UserRow) => usersApi.remove(user.id),
    onSuccess: (_result, user) => {
      setError(null);
      void qc.invalidateQueries({ queryKey: ['users'] });
      actionToast.success(t('users.deletedToast'), t('users.toastBody', { name: user.username }));
    },
    onError: (deleteError) => {
      const { message } = apiErrorOf(deleteError, t);
      setError({ titleKey: 'users.deleteFailed', message });
      actionToast.error(t('users.deleteFailed'), message);
    },
  });

  const resetAccess = useMutation({
    mutationFn: (user: UserRow) => usersApi.resetAccess(user.id),
    onSuccess: (_result, user) => {
      setError(null);
      void qc.invalidateQueries({ queryKey: ['users'] });
      void qc.invalidateQueries({ queryKey: ['activation-requests'] });
      actionToast.success(t('users.resetAccessToast'), t('users.toastBody', { name: user.username }));
    },
    onError: (resetError) => {
      const { message } = apiErrorOf(resetError, t);
      setError({ titleKey: 'users.resetAccessFailed', message });
      actionToast.error(t('users.resetAccessFailed'), message);
    },
  });

  const issueSetupCode = useMutation({
    mutationFn: (user: SetupCodeTarget) => usersApi.issueSetupCode(user.id),
    onSuccess: (result, user) => {
      setError(null);
      void qc.invalidateQueries({ queryKey: ['users'] });
      void qc.invalidateQueries({ queryKey: SETUP_CODE_REQUESTS_KEY });
      setIssued({ code: result.setupCode, expiresAt: result.setupCodeExpiresAt, username: user.username });
    },
    onError: (issueError) => {
      const { message } = apiErrorOf(issueError, t);
      setError({ titleKey: 'users.setup.issueFailed', message });
      actionToast.error(t('users.setup.issueFailed'), message);
    },
  });

  const unlockSelfService = useMutation({
    mutationFn: (user: UserRow) => usersApi.unlockSelfService(user.id),
    onSuccess: (_result, user) => {
      setError(null);
      void qc.invalidateQueries({ queryKey: ['users'] });
      actionToast.success(t('users.unlockSelfServiceToast'), t('users.toastBody', { name: user.username }));
    },
    onError: (unlockError) => {
      const { message } = apiErrorOf(unlockError, t);
      setError({ titleKey: 'users.unlockSelfServiceFailed', message });
      actionToast.error(t('users.unlockSelfServiceFailed'), message);
    },
  });

  const rows = query.data?.data ?? [];
  const total = query.data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (query.data && page > pageCount) setPage(pageCount);

  const asyncCopy = {
    loadingLabel: t('common.loading'),
    emptyTitle: t('users.empty'),
    filteredEmptyTitle: t('users.filteredEmpty'),
    filteredEmptyDescription: t('users.filteredEmptyHint'),
    errorTitle: t('common.loadFailed'),
    errorDescription: queryErrorDescription(query.error, t),
    retryLabel: t('common.retry'),
  };

  const addButton = (
    <Button
      onClick={() => setEditing('new')}
      className="w-full px-3 sm:w-auto"
    >
      <Plus data-icon="inline-start" aria-hidden="true" className="size-4" />
      {t('users.newButton')}
    </Button>
  );

  const requestCount = (activationRequests.data?.data.length ?? 0) + (setupCodeRequests.data?.length ?? 0);

  const requestsPending = activationRequests.isPending || setupCodeRequests.isPending;
  const requestsFailed = activationRequests.isError || setupCodeRequests.isError;
  const requestsList = (
    <div className="flex min-w-0 flex-col gap-4">
      {requestsFailed ? (
        <AsyncState state="error" {...asyncCopy}
          errorDescription={queryErrorDescription(activationRequests.error ?? setupCodeRequests.error, t)}
          onRetry={() => {
            if (activationRequests.isError) void activationRequests.refetch();
            if (setupCodeRequests.isError) void setupCodeRequests.refetch();
          }} />
      ) : null}
      {requestCount > 0 ? (
        <>
          <ActivationRequestsPanel />
          <SetupCodeRequestsPanel
            issuing={issueSetupCode.isPending}
            onIssue={(target) =>
              ask({
                title: t('users.setup.issueConfirmTitle'),
                description: t('users.setup.issueConfirmBody', { name: target.username }),
                confirmLabel: t('users.setup.issueConfirmLabel'),
                onConfirm: () => issueSetupCode.mutate(target),
              })
            }
          />
        </>
      ) : !requestsFailed ? (
        <AsyncState state={requestsPending ? 'loading' : 'empty'} {...asyncCopy}
          emptyTitle={t('users.requests.empty')} className="rounded-xl border border-solid border-border bg-card" />
      ) : null}
    </div>
  );

  const toolbar = (
    <DataToolbar label={t('users.toolbar')} className="users-toolbar">
      <div className="users-search relative min-w-0">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          aria-label={t('users.search')}
          placeholder={t('users.searchPlaceholder')}
          title={t('users.searchPlaceholder')}
          className="min-h-11 pl-9"
        />
      </div>
      <Tabs value={accountType} onValueChange={(value) => {
        setAccountType(value === 'mobile' || value === 'web' ? value : 'all');
        setPage(1);
      }} className="users-filter">
        <TabsList aria-label={t('users.filter.label')} className="w-full sm:w-auto">
          {ACCOUNT_FILTERS.map((value) => (
            <TabsTrigger key={value} value={value} className="flex-1 sm:flex-none">
              {t(`users.filter.${value}`)}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {canManage ? <div className="users-add">{addButton}</div> : null}
    </DataToolbar>
  );

  const usersList = (
    <div className="flex min-w-0 flex-col gap-3">
      {error ? (
        <Alert variant="destructive" feedbackScope="page">
          <AlertTitle>{t(error.titleKey)}</AlertTitle>
          <AlertDescription>{error.message}</AlertDescription>
        </Alert>
      ) : null}

      <DataTableFrame
        toolbar={toolbar}
        className="users-directory"
        label={t('users.tableCaption')}
        footer={
          <>
            <p aria-live="polite">{t('users.summary', { shown: rows.length, total })}</p>
            {!query.isPending && !query.isError && pageCount > 1 ? (
              <DataPagination
                page={page}
                pageCount={pageCount}
                label={t('users.tableCaption')}
                onPageChange={setPage}
                disabled={query.isFetching}
              />
            ) : null}
          </>
        }
      >
        {query.isPending ? (
          <AsyncState state="loading" {...asyncCopy} />
        ) : query.isError ? (
          <AsyncState state="error" {...asyncCopy} onRetry={() => void query.refetch()} />
        ) : rows.length === 0 ? (
          <AsyncState
            state={q || accountType !== 'all' ? 'filtered-empty' : 'empty'}
            {...asyncCopy}
          />
        ) : (
          <Table className="users-table table-fixed">
            <TableCaption className="sr-only">{t('users.tableCaption')}</TableCaption>
            <TableHeader className="[&_th]:bg-muted">
              <TableRow>
                <TableHead className="w-[10%]">{t('users.column.username')}</TableHead>
                <TableHead className="w-[12%]">{t('users.column.name')}</TableHead>
                <TableHead className="w-[8%]">{t('users.column.role')}</TableHead>
                <TableHead>{t('users.column.accessStatus')}</TableHead>
                <TableHead className="w-[14%]">{t('users.column.email')}</TableHead>
                <TableHead className="w-[5.5rem]">{t('users.column.phone')}</TableHead>
                <TableHead className="w-[5.5rem]">{t('users.column.azure')}</TableHead>
                <TableHead className="w-20">{t('users.column.sso')}</TableHead>
                <TableHead className="w-[13%]">{t('users.column.statusLastLogin')}</TableHead>
                {canManage ? (
                  <TableHead className="w-[6.25rem] text-right [@media(pointer:coarse)]:w-[7.5rem]">
                    {t('users.column.actions')}
                  </TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((user) => {
                const actions = new Set(user.availableActions);
                const ssoEnabled = user.azureLinked && user.ssoEnabled;
                const accessAction = actions.has('restore')
                  ? 'restore'
                  : actions.has('suspend')
                    ? 'suspend'
                    : null;
                const statusKey = STATUS_KEY[user.status];
                const canResetAccess = actions.has('reset-access');
                const canManageDevices = actions.has('manage-devices');
                const canUnlockSelfService = actions.has('unlock-self-service');
                const canIssueSetupCode = actions.has('issue-setup-code');
                const hasMenu =
                  Boolean(accessAction) ||
                  actions.has('delete') ||
                  canResetAccess ||
                  canManageDevices ||
                  canUnlockSelfService ||
                  canIssueSetupCode;
                const isMobileUser = user.roleCode === 'TEAM_LEADER';
                const setupBadge = isMobileUser ? null : passwordSetupBadge(user.passwordSetup);
                const setupRequested = !isMobileUser && Boolean(user.passwordSetup?.requestedAt);
                const hasAccessStatus = user.mobileAccess || setupRequested || setupBadge;
                return (
                  <TableRow key={user.id} className="hover:bg-muted/50 focus-within:bg-accent/50">
                    <TableCell className="users-account font-semibold text-ink">{user.username}</TableCell>
                    <TableCell className="users-name">
                      <span className="flex flex-col gap-0.5">
                        <span className="font-medium">{[user.firstName, user.lastName].filter(Boolean).join(' ')}</span>
                        {user.employeeCode ? (
                          <span className="nwl-mono text-caption text-muted-foreground">{user.employeeCode}</span>
                        ) : null}
                      </span>
                    </TableCell>
                    <TableCell className="users-role">
                      {user.roleName}
                    </TableCell>
                    <TableCell className="users-access" data-empty={!hasAccessStatus}>
                      <span className="flex flex-col items-start gap-1">
                        {!hasAccessStatus ? <span className="text-muted-foreground">—</span> : null}
                        <MobileAccessBadges view={user.mobileAccess} />
                        {setupRequested ? (
                          <StatusBadge tone="info">{t('users.setupRequest.badge')}</StatusBadge>
                        ) : null}
                        {setupBadge ? (
                          <StatusBadge tone={setupBadge.tone}>{t(setupBadge.key)}</StatusBadge>
                        ) : null}
                        {setupBadge?.tone === 'warning' && setupBadge.at ? (
                          <span className="text-caption text-muted-foreground">
                            {t('users.setup.pendingUntil', { time: formatDateTime(setupBadge.at, language) })}
                          </span>
                        ) : null}
                      </span>
                    </TableCell>
                    <TableCell className="users-email text-caption">{user.email ?? '—'}</TableCell>
                    <TableCell className="users-phone text-caption">
                      {isMobileUser && !hasUsablePhone(user.phone)
                        ? <StatusBadge tone="warning">{t('users.phoneMissing')}</StatusBadge>
                        : user.phone || '—'}
                    </TableCell>
                    <TableCell className="users-ms" data-label={t('users.column.azure')}>
                      <StatusBadge tone={user.azureLinked ? 'success' : 'neutral'}>
                        {t(user.azureLinked ? 'users.azure.linked' : 'users.azure.notLinked')}
                      </StatusBadge>
                    </TableCell>
                    <TableCell className="users-sso" data-label={t('users.column.sso')}>
                      {canManage && actions.has('edit') ? (
                        <button
                          type="button"
                          role="switch"
                          aria-checked={ssoEnabled}
                          aria-label={t('users.sso.toggleLabel', { name: user.username })}
                          aria-disabled={setSso.isPending || undefined}
                          disabled={!user.azureLinked}
                          title={!user.azureLinked ? t('users.sso.linkRequired') : undefined}
                          className="group inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-md text-caption focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 aria-disabled:cursor-wait aria-disabled:opacity-60 disabled:cursor-not-allowed disabled:opacity-60 [@media(pointer:coarse)]:min-h-11"
                          onClick={() => {
                            if (setSso.isPending) return;
                            if (!ssoEnabled) {
                              setSso.mutate({ user, enabled: true });
                              return;
                            }
                            ask({
                              title: t('users.sso.disableTitle'),
                              description: [
                                t('users.sso.disableBody', { name: user.username }),
                                user.hasPassword ? '' : t('users.sso.noPassword'),
                              ].filter(Boolean).join(' '),
                              confirmLabel: t('users.sso.disableConfirm'),
                              tone: 'destructive',
                              onConfirm: () => setSso.mutate({ user, enabled: false }),
                            });
                          }}
                        >
                          <span aria-hidden="true" className={cn(
                            'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors motion-reduce:transition-none',
                            ssoEnabled ? 'border-primary bg-primary' : 'border-input bg-muted',
                          )}>
                            <span className={cn(
                              'size-3.5 rounded-full shadow-sm transition-transform motion-reduce:transition-none',
                              ssoEnabled ? 'translate-x-[18px] bg-primary-foreground' : 'translate-x-0.5 bg-muted-foreground',
                            )} />
                          </span>
                          <span className={ssoEnabled ? 'text-foreground' : 'text-muted-foreground'}>
                            {t(ssoEnabled ? 'users.sso.enabled' : 'users.sso.disabled')}
                          </span>
                        </button>
                      ) : (
                        <StatusBadge tone={ssoEnabled ? 'success' : 'warning'}>
                          {t(ssoEnabled ? 'users.sso.enabled' : 'users.sso.disabled')}
                        </StatusBadge>
                      )}
                    </TableCell>
                    <TableCell className="users-status">
                      <div className="flex flex-col items-start gap-1">
                        <StatusBadge tone={STATUS_TONE[user.status] ?? 'neutral'} className="font-semibold">
                          {statusKey ? t(statusKey) : String(user.status)}
                        </StatusBadge>
                        <span className="text-caption text-muted-foreground" data-label={t('users.lastLogin')}>
                          {user.lastLoginAt
                            ? formatDateTime(user.lastLoginAt, language)
                            : t('users.neverLoggedIn')}
                        </span>
                      </div>
                    </TableCell>
                    {canManage ? (
                      <TableCell className="users-actions text-right">
                        <div className="flex items-center justify-end gap-1">
                          {actions.has('edit') ? (
                            <ToolButton
                              tone="edit"
                              aria-label={t('users.editUser', { name: user.username })}
                              title={t('users.editUser', { name: user.username })}
                              onClick={() => setEditing(user)}
                            >
                              <Pencil aria-hidden="true" />
                            </ToolButton>
                          ) : null}
                          {hasMenu ? (
                            <RowActionsMenu label={t('users.moreActions', { name: user.username })}>
                              {accessAction ? (
                                <RowActionItem
                                  icon={
                                    accessAction === 'restore' ? (
                                      <UserCheck aria-hidden="true" />
                                    ) : (
                                      <UserX aria-hidden="true" />
                                    )
                                  }
                                  label={t(
                                    accessAction === 'restore'
                                      ? 'users.restoreUser'
                                      : 'users.suspendUser',
                                    { name: user.username },
                                  )}
                                  tone={accessAction === 'restore' ? 'neutral' : 'danger'}
                                  disabled={setAccess.isPending}
                                  onSelect={() => {
                                    const enabled = accessAction === 'restore';
                                    ask({
                                      title: t(
                                        enabled
                                          ? 'users.restoreConfirmTitle'
                                          : 'users.suspendConfirmTitle',
                                      ),
                                      description: t(
                                        enabled
                                          ? 'users.restoreConfirmBody'
                                          : 'users.suspendConfirmBody',
                                        { name: user.username },
                                      ),
                                      confirmLabel: t(
                                        enabled
                                          ? 'users.restoreConfirmLabel'
                                          : 'users.suspendConfirmLabel',
                                      ),
                                      tone: enabled ? 'default' : 'destructive',
                                      onConfirm: () => setAccess.mutate({ user, enabled }),
                                    });
                                  }}
                                />
                              ) : null}
                              {canIssueSetupCode ? (
                                <RowActionItem
                                  icon={<KeySquare aria-hidden="true" />}
                                  label={t('users.setup.issue', { name: user.username })}
                                  tone="neutral"
                                  disabled={issueSetupCode.isPending}
                                  onSelect={() =>
                                    ask({
                                      title: t('users.setup.issueConfirmTitle'),
                                      description: t('users.setup.issueConfirmBody', { name: user.username }),
                                      confirmLabel: t('users.setup.issueConfirmLabel'),
                                      onConfirm: () => issueSetupCode.mutate(user),
                                    })
                                  }
                                />
                              ) : null}
                              {canManageDevices ? (
                                <RowActionItem
                                  icon={<Smartphone aria-hidden="true" />}
                                  label={t('users.devices.menu', { name: user.username })}
                                  tone="neutral"
                                  onSelect={() => setDevicesOf(user)}
                                />
                              ) : null}
                              {canResetAccess ? (
                                <RowActionItem
                                  icon={<KeyRound aria-hidden="true" />}
                                  label={t('users.resetAccess', { name: user.username })}
                                  tone="danger"
                                  disabled={resetAccess.isPending}
                                  onSelect={() =>
                                    ask({
                                      title: t('users.resetAccessConfirmTitle'),
                                      description: t('users.resetAccessConfirmBody', { name: user.username }),
                                      confirmLabel: t('users.resetAccessConfirmLabel'),
                                      tone: 'destructive',
                                      onConfirm: () => resetAccess.mutate(user),
                                    })
                                  }
                                />
                              ) : null}
                              {canUnlockSelfService ? (
                                <RowActionItem
                                  icon={<LockOpen aria-hidden="true" />}
                                  label={t('users.unlockSelfService', { name: user.username })}
                                  tone="neutral"
                                  disabled={unlockSelfService.isPending}
                                  onSelect={() => unlockSelfService.mutate(user)}
                                />
                              ) : null}
                              {actions.has('delete') ? (
                                <RowActionItem
                                  icon={<Trash2 aria-hidden="true" />}
                                  label={t('users.deleteUser', { name: user.username })}
                                  tone="danger"
                                  disabled={remove.isPending}
                                  onSelect={() =>
                                    ask({
                                      title: t('common.confirmDeleteTitle'),
                                      description: t('users.deleteConfirm', {
                                        name: user.username,
                                      }),
                                      confirmLabel: t('common.delete'),
                                      tone: 'destructive',
                                      onConfirm: () => remove.mutate(user),
                                    })
                                  }
                                />
                              ) : null}
                            </RowActionsMenu>
                          ) : null}
                        </div>
                      </TableCell>
                    ) : null}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </DataTableFrame>
    </div>
  );

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-[1600px] flex-col gap-3">
      <PageHeader title={t('users.title')} description={t('users.description')} />

      <Tabs value={tab} onValueChange={(value) => setTab(usersTabOf(value, tabAccess))}>
        <TabsList variant="underline" aria-label={t('users.tabs.label')} className="flex-wrap gap-x-5 gap-y-1 max-sm:gap-x-3 max-sm:[&>button]:whitespace-normal">
          <TabsTrigger variant="underline" value="users">
            {t('users.tab.users')}
          </TabsTrigger>
          {canManage ? (
            <TabsTrigger variant="underline" value="requests" className="gap-2">
              <span>{t('users.tab.requests')}</span>
              {requestCount > 0 ? (
                <span className="min-w-5 rounded-md bg-accent px-1.5 text-center text-xs font-semibold tabular-nums text-accent-foreground">
                  {requestCount}
                </span>
              ) : null}
            </TabsTrigger>
          ) : null}
          {canReadRoles ? (
            <TabsTrigger variant="underline" value="roles">
              {t('users.tab.roles')}
            </TabsTrigger>
          ) : null}
        </TabsList>
        <TabsContent value="users">{usersList}</TabsContent>
        {canManage ? <TabsContent value="requests">{requestsList}</TabsContent> : null}
        {canReadRoles ? (
          <TabsContent value="roles">
            <RolePermissionsPanel readOnly={!canManageRoles} />
          </TabsContent>
        ) : null}
      </Tabs>

      {editing ? (
        <UserFormDialog
          user={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
        />
      ) : null}

      {devicesOf ? <UserDevicesDialog user={devicesOf} onClose={() => setDevicesOf(null)} /> : null}

      {issued ? (
        <SetupCodeDialog
          code={issued.code}
          expiresAt={issued.expiresAt}
          username={issued.username}
          onClose={() => setIssued(null)}
        />
      ) : null}

      {confirmDialog}
    </div>
  );
}
