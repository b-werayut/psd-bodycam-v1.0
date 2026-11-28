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
import type { TranslationKey } from '@/i18n/locales/th';
import { useLanguage } from '@/i18n/useLanguage';
import { apiErrorOf } from '@/lib/apiError';
import { queryErrorDescription } from '@/lib/queryErrorCopy';
import { PERMISSION_CATALOG, groupPermissions } from '../permissionCatalog';
import { rolesApi, type RoleRow } from '../users.api';

const GROUPS = groupPermissions();
const isSuperAdmin = (role: RoleRow) => role.code === 'SUPER_ADMIN';

/**
 * Permission matrix. The server decides: `readOnly` when the caller lacks roles:manage (ADMIN sees
 * the matrix but cannot change it), and the SUPER_ADMIN-reserved codes from GET /roles are locked for every
 * role but SUPER_ADMIN — the server would refuse them anyway (400 PERMISSION_RESERVED_FOR_SUPER_ADMIN).
 */
export function RolePermissionsPanel({ readOnly }: { readOnly: boolean }) {
  const { t } = useLanguage();
  const matrixId = useId();
  const qc = useQueryClient();
  const [draft, setDraft] = useState<Record<string, string[]>>({});
  const [error, setError] = useState<string | null>(null);

  const roles = useQuery({ queryKey: ['roles'], queryFn: rolesApi.list });
  const roleList = roles.data?.roles ?? [];
  const reserved = new Set(roles.data?.reservedPermissions ?? []);
  const editable = roleList.filter((role) => !isSuperAdmin(role));
  const permissionQueries = useQueries({
    queries: editable.map((role) => ({
      queryKey: ['roles', role.id, 'permissions'],
      queryFn: () => rolesApi.permissions(role.id),
    })),
  });
  const serverOf = (roleId: string): string[] | undefined => {
    const index = editable.findIndex((role) => role.id === roleId);
    return index === -1 ? undefined : permissionQueries[index]?.data;
  };
  const ready = roles.isSuccess && permissionQueries.every((q) => q.isSuccess);
  const failed = roles.isError || permissionQueries.some((q) => q.isError);
  const loadError = roles.error ?? permissionQueries.find((q) => q.isError)?.error ?? null;

  const checkedOf = (role: RoleRow): ReadonlySet<string> =>
    isSuperAdmin(role) ? new Set(PERMISSION_CATALOG) : new Set(draft[role.id] ?? serverOf(role.id) ?? []);

  const dirtyRoles = editable.filter((role) => {
    const edited = draft[role.id];
    if (!edited) return false;
    const server = new Set(serverOf(role.id) ?? []);
    return edited.length !== server.size || edited.some((code) => !server.has(code));
  });

  const toggle = (role: RoleRow, code: string, checked: boolean) =>
    setDraft((prev) => {
      const next = new Set(prev[role.id] ?? serverOf(role.id) ?? []);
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

  return (
    <div className="flex flex-col gap-4">
      {readOnly ? (
        <p className="text-sm text-muted-foreground">{t('users.permissions.readOnlyHint')}</p>
      ) : (
        <div className="flex justify-end">
          <Button
            type="button"
            className="min-h-11 gap-2"
            disabled={dirtyRoles.length === 0 || save.isPending}
            onClick={() => save.mutate()}
          >
            {save.isPending ? (
              <Loader2 data-icon="inline-start" aria-hidden="true" className="animate-spin" />
            ) : null}
            {t('users.roles.save')}
          </Button>
        </div>
      )}

      {error ? (
        <Alert variant="destructive" feedbackScope="page">
          <AlertTitle>{t('users.roles.saveFailed')}</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <DataTableFrame label={t('users.roles.matrix')} viewportClassName="max-h-[min(65dvh,42rem)]">
        <Table className="min-w-[640px]">
          <TableCaption className="sr-only">{t('users.roles.matrix')}</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead className="sticky left-0 top-0 z-30 min-w-48 bg-muted">{t('users.roles.permission')}</TableHead>
              {roleList.map((role) => (
                <TableHead key={role.id} className="sticky top-0 z-20 min-w-28 bg-muted text-center align-top">
                  <div className="flex flex-col items-center gap-1">
                    <span>{role.name}</span>
                    {isSuperAdmin(role) ? (
                      <span className="max-w-40 text-xs font-normal text-muted-foreground">
                        {t('users.roles.adminReadOnly')}
                      </span>
                    ) : null}
                  </div>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {GROUPS.map((group) => (
              <Fragment key={group.resource}>
                <TableRow className="bg-muted/50 hover:bg-muted/50">
                  <TableCell colSpan={roleList.length + 1} className="py-2 font-semibold">
                    {t(`users.resource.${group.resource}` as TranslationKey)}
                  </TableCell>
                </TableRow>
                {group.codes.map((code) => (
                  <TableRow key={code}>
                    <TableCell className="sticky left-0 z-10 max-w-64 bg-card">
                      <span id={`${matrixId}-${code}`} className="block text-control font-medium">{t(`users.permission.${code}` as TranslationKey)}</span>
                      <span className="mt-0.5 block nwl-mono text-xs text-muted-foreground">{code}</span>
                      {reserved.has(code) ? (
                        <span className="block text-xs text-muted-foreground">
                          {t('users.permissions.reservedHint')}
                        </span>
                      ) : null}
                    </TableCell>
                    {roleList.map((role) => (
                      <TableCell key={role.id} className="text-center">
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
                          className="size-5 [@media(pointer:coarse)]:size-6"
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
