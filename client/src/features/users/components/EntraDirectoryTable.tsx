import { Link2, UserPlus } from 'lucide-react';

import { StatusBadge } from '@/components/command-center';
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
import { useLanguage } from '@/i18n/useLanguage';
import { formatDateTime } from '@/lib/time';
import { cn } from '@/lib/utils';
import {
  conflictReasonKey,
  fieldLabelKey,
  rowStatusKey,
  rowStatusTone,
  type DirectoryColumn,
  type EntraDirectoryRow,
} from '../entraSync';

const MONO_FIELDS = new Set(['userPrincipalName', 'mail', 'employeeId', 'onPremisesSamAccountName', 'id']);

export function EntraDirectoryTable({
  rows,
  columns,
  wide,
  selected,
  onToggle,
  onTogglePage,
  onCreate,
  onLink,
  linkPendingUserId,
}: {
  rows: EntraDirectoryRow[];
  columns: DirectoryColumn[];
  wide: boolean;
  selected: ReadonlySet<string>;
  onToggle: (row: EntraDirectoryRow) => void;
  onTogglePage: (rows: EntraDirectoryRow[], checked: boolean) => void;
  onCreate: (row: EntraDirectoryRow) => void;
  onLink: (row: EntraDirectoryRow) => void;
  linkPendingUserId: string | null;
}) {
  const { t, language } = useLanguage();
  const selectable = rows.filter((row) => row.status === 'missing');
  const pageSelected = selectable.length > 0 && selectable.every((row) => selected.has(row.id));

  const partiallySelected = !pageSelected && selectable.some((row) => selected.has(row.id));

  const cellValue = (column: DirectoryColumn, row: EntraDirectoryRow) => {
    const value = column.get(row);
    if (value === null) return <span className="text-muted-foreground">—</span>;
    if (column.field === 'accountEnabled') {
      return t(value === 'true' ? 'users.entraSync.enabled.yes' : 'users.entraSync.enabled.no');
    }
    if (column.field === 'createdDateTime') return formatDateTime(value, language);
    if (column.field === 'id') return <span title={value}>{`${value.slice(0, 8)}…`}</span>;
    return value;
  };

  const statusLabel = (row: EntraDirectoryRow) => {
    const status = t(rowStatusKey(row.status));
    if (row.keptLocalFields.length === 0) return status;
    const fields = row.keptLocalFields
      .map((field) => {
        const labelKey = fieldLabelKey(field);
        return labelKey ? t(labelKey) : field;
      })
      .join(', ');
    return t('users.entraSync.rowStatusWithFields', { status, fields });
  };

  return (
    <Table className={cn('entra-table', wide && 'entra-table-wide')}>
      <TableCaption className="sr-only">{t('users.entraSync.tableCaption')}</TableCaption>
      <TableHeader className="[&_th]:bg-muted">
        <TableRow>
          <TableHead className="entra-select">
            <Checkbox
              aria-label={t('users.entraSync.bulk.selectPage')}
              id="entra-select-page"
              checked={partiallySelected ? 'indeterminate' : pageSelected}
              disabled={selectable.length === 0}
              onCheckedChange={(next) => onTogglePage(selectable, next === true)}
            />
            <label htmlFor="entra-select-page" className="hidden cursor-pointer">
              {t('users.entraSync.bulk.selectPage')}
            </label>
          </TableHead>
          {columns.map((column) => (
            <TableHead key={column.field} data-column={column.field}>
              {t(column.labelKey)}
            </TableHead>
          ))}
          <TableHead className="entra-status">{t('users.entraSync.column.status')}</TableHead>
          <TableHead className="entra-actions text-right">
            {t('users.entraSync.column.actions')}
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow
            key={row.id}
            data-state={row.status === 'missing' && selected.has(row.id) ? 'selected' : undefined}
            className="bg-card hover:bg-muted focus-within:bg-muted"
          >
            <TableCell className="entra-select">
              {row.status === 'missing' ? (
                <Checkbox
                  aria-label={t('users.entraSync.bulk.selectRow', { upn: row.userPrincipalName })}
                  checked={selected.has(row.id)}
                  onCheckedChange={() => onToggle(row)}
                />
              ) : null}
            </TableCell>
            {columns.map((column) => (
              <TableCell
                key={column.field}
                data-column={column.field}
                data-label={t(column.labelKey)}
                className={cn(
                  MONO_FIELDS.has(column.field) && 'nwl-mono text-xs',
                  column.field === 'userPrincipalName' && 'font-medium text-ink',
                  column.field === 'displayName' && 'font-semibold text-ink',
                )}
              >
                {cellValue(column, row)}
              </TableCell>
            ))}
            <TableCell className="entra-status">
              <div className="flex flex-col items-start gap-1">
                <StatusBadge className="whitespace-normal" tone={rowStatusTone(row.status)}>
                  {statusLabel(row)}
                </StatusBadge>
                {row.conflictReason ? (
                  <span className="max-w-72 text-xs text-muted-foreground">
                    {t(conflictReasonKey(row.conflictReason))}
                  </span>
                ) : null}
              </div>
            </TableCell>
            <TableCell className="entra-actions text-right">
              {row.status === 'missing' ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-11 gap-1.5 px-2.5 text-xs font-medium [@media(pointer:fine)]:h-8 [@media(pointer:fine)]:min-h-8"
                  aria-label={t('users.entraSync.createUserFor', { upn: row.userPrincipalName })}
                  onClick={() => onCreate(row)}
                >
                  <UserPlus className="size-3.5" data-icon="inline-start" aria-hidden="true" />
                  <span>{t('users.entraSync.createUser')}</span>
                </Button>
              ) : row.linkTo ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-11 gap-1.5 px-2.5 text-xs font-medium [@media(pointer:fine)]:h-8 [@media(pointer:fine)]:min-h-8"
                  aria-label={t('users.entraSync.linkUserFor', {
                    upn: row.userPrincipalName,
                    username: row.linkTo.username,
                  })}
                  disabled={linkPendingUserId === row.linkTo.userId}
                  onClick={() => onLink(row)}
                >
                  <Link2 className="size-3.5" data-icon="inline-start" aria-hidden="true" />
                  <span>{t('users.entraSync.linkUser')}</span>
                </Button>
              ) : (
                <span className="text-xs text-muted-foreground">
                  {t(
                    row.status === 'conflict'
                      ? 'users.entraSync.actionNeedsReview'
                      : 'users.entraSync.actionHasAccount',
                  )}
                </span>
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
