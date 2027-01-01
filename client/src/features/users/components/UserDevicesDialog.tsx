import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, ShieldOff } from 'lucide-react';

import { AsyncState, DataTableFrame, StatusBadge, ToolButton } from '@/components/command-center';
import { actionToast } from '@/components/ui/action-toast';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle, focusDialogPanel } from '@/components/ui/dialog';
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
import { apiErrorOf } from '@/lib/apiError';
import { formatDateTime } from '@/lib/time';
import { deviceDisplayName, platformKey } from '../userDevices';
import { userDevicesApi, type UserDeviceRow } from '../userDevices.api';
import type { UserRow } from '../users.api';
import { USERS_REFETCH_MS } from '../userRefresh';

export function UserDevicesDialog({ user, onClose }: { user: UserRow; onClose: () => void }) {
  const { t } = useLanguage();
  const { ask, dialog: confirmDialog } = useConfirm();
  const qc = useQueryClient();
  const queryKey = ['user-devices', user.id];
  const title = t('users.devices.title', { name: user.username });

  const query = useQuery({
    queryKey,
    queryFn: () => userDevicesApi.listForUser(user.id),
    refetchInterval: USERS_REFETCH_MS,
  });

  const revoke = useMutation({
    mutationFn: (device: UserDeviceRow) => userDevicesApi.revokeForUser(user.id, device.id),
    onSuccess: (_result, device) => {
      actionToast.success(t('users.devices.revokedToast'), deviceDisplayName(device, t));
      void qc.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (failure) => {
      actionToast.error(t('users.devices.revokeFailed'), apiErrorOf(failure, t).message);
    },
    onSettled: () => void qc.invalidateQueries({ queryKey }),
  });

  const devices = query.data?.data ?? [];

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent closeLabel={t('common.close')} onOpenAutoFocus={focusDialogPanel} className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{t('users.devices.description')}</DialogDescription>
        </DialogHeader>

        <DialogBody>
          {query.isPending || query.isError || devices.length === 0 ? (
            <AsyncState
              state={query.isPending ? 'loading' : query.isError ? 'error' : 'empty'}
              loadingLabel={t('common.loading')}
              emptyTitle={t('users.devices.empty')}
              filteredEmptyTitle={t('users.devices.empty')}
              errorTitle={t('common.loadFailed')}
              retryLabel={t('common.retry')}
              onRetry={() => void query.refetch()}
            />
          ) : (
            <DataTableFrame label={title}>
              <Table className="max-sm:block sm:min-w-[640px]">
                <TableCaption className="sr-only">{title}</TableCaption>
                <TableHeader className="max-sm:sr-only">
                  <TableRow>
                    <TableHead>{t('users.devices.column.device')}</TableHead>
                    <TableHead>{t('users.devices.column.platform')}</TableHead>
                    <TableHead>{t('users.devices.column.boundAt')}</TableHead>
                    <TableHead>{t('users.devices.column.lastSeen')}</TableHead>
                    <TableHead className="w-px whitespace-nowrap text-right">{t('users.column.actions')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="max-sm:block">
                  {devices.map((device) => (
                    <DeviceRow
                      key={device.id}
                      device={device}
                      locked={revoke.isPending}
                      revoking={revoke.isPending && revoke.variables.id === device.id}
                      onRevoke={() =>
                        ask({
                          title: t('users.devices.confirmTitle'),
                          description: t('users.devices.confirmBody', { device: deviceDisplayName(device, t) }),
                          confirmLabel: t('users.devices.confirmLabel'),
                          tone: 'destructive',
                          onConfirm: () => revoke.mutate(device),
                        })
                      }
                    />
                  ))}
                </TableBody>
              </Table>
            </DataTableFrame>
          )}
        </DialogBody>

        {confirmDialog}
      </DialogContent>
    </Dialog>
  );
}

function DeviceRow({
  device,
  locked,
  revoking,
  onRevoke,
}: {
  device: UserDeviceRow;
  locked: boolean;
  revoking: boolean;
  onRevoke: () => void;
}) {
  const { t, language } = useLanguage();
  const name = deviceDisplayName(device, t);
  return (
    <TableRow className="max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:gap-x-3 max-sm:p-3 max-sm:[&>td]:h-auto max-sm:[&>td]:p-0">
      <TableCell className="max-sm:pb-0.5">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-medium">{name}</span>
          {device.pinLocked ? <StatusBadge tone="warning">{t('users.devices.pinLocked')}</StatusBadge> : null}
          {device.pushEnabled ? null : <StatusBadge tone="neutral">{t('users.devices.pushOff')}</StatusBadge>}
        </span>
      </TableCell>
      <TableCell className="text-control max-sm:text-caption max-sm:text-muted-foreground">{t(platformKey(device.platform))}</TableCell>
      <TableCell className="text-control text-muted-foreground max-sm:text-caption">
        <span className="sm:hidden">{t('users.devices.column.boundAt')} </span>
        {formatDateTime(device.boundAt, language)}
      </TableCell>
      <TableCell className="text-control text-muted-foreground max-sm:text-caption">
        <span className="sm:hidden">{t('users.devices.column.lastSeen')} </span>
        {device.lastSeenAt ? formatDateTime(device.lastSeenAt, language) : t('users.devices.neverUsed')}
      </TableCell>
      <TableCell className="whitespace-nowrap text-right max-sm:col-start-2 sm:w-px max-sm:row-span-4 max-sm:row-start-1">
        <ToolButton tone="danger" aria-label={t('users.devices.revokeDevice', { device: name })} disabled={locked} onClick={onRevoke}>
          {revoking ? <Loader2 aria-hidden="true" className="animate-spin" /> : <ShieldOff aria-hidden="true" />}
        </ToolButton>
      </TableCell>
    </TableRow>
  );
}
