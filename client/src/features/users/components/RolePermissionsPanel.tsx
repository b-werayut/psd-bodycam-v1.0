import { Fragment, useId, useState } from 'react';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';

import { AsyncState, DataTableFrame } from '@/components/command-center';
import { actionToast } from '@/components/ui/action-toast';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { translateDynamicKey } from '@/i18n/translate';
import { useLanguage } from '@/i18n/useLanguage';
import { apiErrorOf } from '@/lib/apiError';
import { queryErrorDescription } from '@/lib/queryErrorCopy';
import { PERMISSION_CATALOG, groupPermissions } from '../permissionCatalog';
import { rolesApi, type RoleRow } from '../users.api';

const GROUPS = groupPermissions();
const isSuperAdmin = (role: RoleRow) => role.code === 'SUPER_ADMIN';

export function RolePermissionsPanel({ readOnly }: { readOnly: boolean }) {
  const { t, language } = useLanguage();
  const matrixId = useId();
  const superAdminHintId = `${matrixId}-super-admin`;
  const qc = useQueryClient();
  const [draft, setDraft] = useState<Record<string, string[]>>({});
  const [error, setError] = useState<string | null>(null);

  const roles = useQuery({ queryKey: ['roles'], queryFn: rolesApi.list });
  const roleList = roles.data?.roles ?? [];
  const hasSuperAdmin = roleList.some(isSuperAdmin);
  const reserved = new Set(roles.data?.reservedPermissions ?? []);
  const editable = roleList.filter((role) => !isSuperAdmin(role));
  const permissionQueries = useQueries({
    queries: editable.map((role) => ({
      queryKey: ['roles', role.id, 'permissions'],
      queryFn: () => rolesApi.permissions(role.id),
    })),
  });
  const serverPermissions: Record<string, string[]> = Object.fromEntries(
    editable.map((role, index) => [role.id, permissionQueries[index]?.data ?? []]),
  );
  const ready = roles.isSuccess && permissionQueries.every((q) => q.isSuccess);
  const failed = roles.isError || permissionQueries.some((q) => q.isError);
  const loadError = roles.error ?? permissionQueries.find((q) => q.isError)?.error ?? null;

  const checkedOf = (role: RoleRow): ReadonlySet<string> =>
    isSuperAdmin(role) ? new Set(PERMISSION_CATALOG) : new Set(draft[role.id] ?? serverPermissions[role.id]);

  const dirtyRoles = editable.filter((role) => {
    const edited = draft[role.id];
    if (!edited) return false;
    const server = new Set(serverPermissions[role.id]);
    return edited.length !== server.size || edited.some((code) => !server.has(code));
  });

  const toggle = (role: RoleRow, code: string, checked: boolean) =>
    setDraft((prev) => {
      const next = new Set(prev[role.id] ?? serverPermissions[role.id]);
      if (checked) next.add(code);
      else next.delete(code);
      return { ...prev, [role.id]: [...next] };
    });

  const save = useMutation({
    mutationFn: async () => {
      for (const role of dirtyRoles) {
        const wanted = new Set(draft[role.id]);
        await rolesApi.savePermissions(
          role.id,
          PERMISSION_CATALOG.filter((code) => wanted.has(code) && !reserved.has(code)),
        );
        await qc.invalidateQueries({ queryKey: ['roles', role.id, 'permissions'] });
        setDraft((prev) => {
          const rest = { ...prev };
          delete rest[role.id];
          return rest;
        });
      }
      return dirtyRoles.length;
    },
    onSuccess: (count) => {
      setError(null);
      actionToast.success(
        t('users.roles.savedToast'),
        t('users.roles.savedToastBody', { count }),
      );
    },
    onError: (saveError) => {
      const { message } = apiErrorOf(saveError, t);
      setError(message);
      actionToast.error(t('users.roles.saveFailed'), message);
    },
  });

  if (failed) {
    return (
      <AsyncState
        state="error"
        loadingLabel={t('common.loading')}
        emptyTitle={t('users.roles.empty')}
        filteredEmptyTitle={t('users.roles.empty')}
        errorTitle={t('common.loadFailed')}
        errorDescription={queryErrorDescription(loadError, t)}
        retryLabel={t('common.retry')}
        onRetry={() => {
          void roles.refetch();
          permissionQueries.forEach((q) => void q.refetch());
        }}
      />
    );
  }
  if (!ready) {
    return (
      <AsyncState
        state="loading"
        loadingLabel={t('common.loading')}
        emptyTitle={t('users.roles.empty')}
        filteredEmptyTitle={t('users.roles.empty')}
        errorTitle={t('common.loadFailed')}
        retryLabel={t('common.retry')}
      />
    );
  }

  const toolbar = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 flex-[1_1_10rem] space-y-1">
        <h2 className="text-control font-semibold text-ink">{t('users.roles.matrix')}</h2>
        <div className="text-caption text-muted-foreground">
          {readOnly ? <p>{t('users.permissions.readOnlyHint')}</p> : null}
          {hasSuperAdmin ? <p id={superAdminHintId}>{t('users.roles.adminReadOnly')}</p> : null}
        </div>
      </div>
      {!readOnly ? (
        <Button
          type="button"
          className="ml-auto shrink-0 px-3"
          disabled={dirtyRoles.length === 0 || save.isPending}
          onClick={() => save.mutate()}
        >
          {save.isPending ? (
            <Loader2 data-icon="inline-start" aria-hidden="true" className="animate-spin" />
          ) : null}
          {t('users.roles.save')}
        </Button>
      ) : null}
    </div>
  );

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {error ? (
        <Alert variant="destructive" feedbackScope="page">
          <AlertTitle>{t('users.roles.saveFailed')}</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <DataTableFrame label={t('users.roles.matrix')} toolbar={toolbar}
        viewportClassName="max-h-[clamp(18rem,calc(100dvh-19rem),48rem)] [scrollbar-gutter:stable] scroll-pt-16">
        <Table
          className="table-fixed [--permission-column-width:8.5rem] [--role-column-width:6.5rem] sm:[--permission-column-width:clamp(13rem,18vw,20rem)] sm:[--role-column-width:8rem]"
          style={{ minWidth: `calc(var(--permission-column-width) + ${roleList.length} * var(--role-column-width))` }}
        >
          <TableCaption className="sr-only">{t('users.roles.matrix')}</TableCaption>
          <colgroup>
            <col className="w-[var(--permission-column-width)]" />
          </colgroup>
          <TableHeader>
            <TableRow>
              <TableHead className="sticky left-0 top-0 z-30 bg-muted px-3 text-control text-foreground shadow-[inset_-1px_0_oklch(var(--border))] sm:px-4">
                {t('users.roles.permission')}
              </TableHead>
              {roleList.map((role) => (
                <TableHead
                  key={role.id}
                  aria-describedby={isSuperAdmin(role) ? superAdminHintId : undefined}
                  className="sticky top-0 z-20 bg-muted px-1 py-2 text-center text-control text-foreground [overflow-wrap:anywhere] sm:px-3"
                >
                  {role.name}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {GROUPS.map((group) => (
              <Fragment key={group.resource}>
                <TableRow className="bg-muted/50 hover:bg-muted/50">
                  <TableCell colSpan={roleList.length + 1} className="px-3 py-1.5 text-caption font-semibold text-ink sm:px-4 [@media(pointer:fine)]:h-8">
                    <span className="sticky left-3 inline-block sm:left-4">
                      {translateDynamicKey(language, `users.resource.${group.resource}`)}
                    </span>
                  </TableCell>
                </TableRow>
                {group.codes.map((code) => (
                  <TableRow key={code}>
                    <TableCell className="sticky left-0 z-10 bg-card px-3 shadow-[inset_-1px_0_oklch(var(--border))] [overflow-wrap:anywhere] sm:px-4">
                      <span id={`${matrixId}-${code}`} className="block text-control font-medium">{translateDynamicKey(language, `users.permission.${code}`)}</span>
                      <span className="mt-0.5 block nwl-mono text-xs text-muted-foreground">{code}</span>
                      {reserved.has(code) ? (
                        <span className="block text-xs text-muted-foreground">
                          {t('users.permissions.reservedHint')}
                        </span>
                      ) : null}
                    </TableCell>
                    {roleList.map((role) => (
                      <TableCell key={role.id} className="px-0 text-center">
                        <Checkbox
                          aria-describedby={`${matrixId}-${code}`}
                          aria-label={t('users.roles.cell', {
                            permission: code,
                            role: role.name,
                          })}
                          checked={checkedOf(role).has(code)}
                          disabled={
                            readOnly ||
                            isSuperAdmin(role) ||
                            (reserved.has(code) && !isSuperAdmin(role)) ||
                            save.isPending
                          }
                          onCheckedChange={(next) => toggle(role, code, next === true)}
                          className="relative size-5 border-input data-[state=checked]:border-primary [@media(pointer:coarse)]:size-6 [@media(pointer:coarse)]:after:absolute [@media(pointer:coarse)]:after:-inset-2.5"
                        />
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </Fragment>
            ))}
          </TableBody>
        </Table>
      </DataTableFrame>
    </div>
  );
}
