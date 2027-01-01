import { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Loader2, RotateCcw } from 'lucide-react';

import { AsyncState, DataTableFrame, PageHeader } from '@/components/command-center';
import { actionToast } from '@/components/ui/action-toast';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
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
import { TabCount, Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useLanguage } from '@/i18n/useLanguage';
import { cn } from '@/lib/utils';
import { apiErrorOf } from '@/lib/apiError';
import { queryErrorDescription } from '@/lib/queryErrorCopy';
import { CATEGORY_LABEL_KEY, boundHint, isTruthySetting, validateSettingInput } from './settingForm';
import { SETTINGS_KEY, VALUE_TYPE, settingsApi, type SettingItem } from './settings.api';
import './settings.css';

const COLUMN_COUNT = 4;

function SettingRow({ item }: { item: SettingItem }) {
  const { t } = useLanguage();
  const qc = useQueryClient();
  const isBool = item.valueType === VALUE_TYPE.BOOL;
  const [draft, setDraft] = useState(item.value);
  const [seenValue, setSeenValue] = useState(item.value);
  if (item.value !== seenValue) {
    setSeenValue(item.value);
    if (draft === seenValue) setDraft(item.value);
  }
  const [serverError, setServerError] = useState<string | null>(null);
  const baseId = useId();
  const messageId = `${baseId}-msg`;

  const errorKey = isBool ? null : validateSettingInput(item, draft);
  const hintKey = boundHint(item);
  const params = { min: item.min ?? '', max: item.max ?? '' };
  const dirty = draft.trim() !== item.value.trim();

  const save = useMutation({
    mutationFn: (value: string) => settingsApi.update(item.key, value),
    onSuccess: (updated) => {
      setServerError(null);
      setDraft(updated.value);
      void qc.invalidateQueries({ queryKey: SETTINGS_KEY });
      actionToast.success(t('settings.savedToast'), t('settings.savedToastBody', { key: item.key }));
    },
    onError: (error) => {
      const { message } = apiErrorOf(error, t);
      if (isBool) setDraft(item.value);
      setServerError(message);
      actionToast.error(t('settings.saveFailed'), message);
    },
  });

  const message = serverError ?? (errorKey ? t(errorKey, params) : null);
  const describedBy = isBool || message || hintKey ? messageId : undefined;

  return (
    <TableRow data-state={!isBool && dirty ? 'selected' : undefined}>
      <TableCell className="setting-name">
        <label htmlFor={`${baseId}-value`} className="block font-semibold text-ink">
          {item.description || item.key}
        </label>
      </TableCell>
      <TableCell className="setting-key nwl-mono text-caption text-muted-foreground">
        {item.description ? item.key : null}
      </TableCell>
      <TableCell className="setting-value">
        {isBool ? (
          <label className="flex min-h-11 w-fit cursor-pointer items-center gap-2.5 [@media(pointer:fine)]:min-h-9">
            <Checkbox
              id={`${baseId}-value`}
              checked={isTruthySetting(draft)}
              disabled={save.isPending}
              onCheckedChange={(checked) => {
                const next = checked === true ? 'true' : 'false';
                setDraft(next);
                setServerError(null);
                save.mutate(next);
              }}
              aria-describedby={describedBy}
              aria-invalid={Boolean(serverError)}
              aria-label={t('settings.toggle', { key: item.key })}
            />
            <span>{t(isTruthySetting(draft) ? 'settings.enabled' : 'settings.disabled')}</span>
          </label>
        ) : (
          <div className="flex min-w-0 items-center gap-2">
            <Input
              id={`${baseId}-value`}
              placeholder={item.value ? t('settings.valuePlaceholder', { value: item.value }) : undefined}
              value={draft}
              onChange={(event) => {
                setDraft(event.target.value);
                setServerError(null);
              }}
              inputMode={item.valueType === VALUE_TYPE.INT ? 'numeric' : 'text'}
              aria-label={t('settings.valueOf', { key: item.key })}
              aria-invalid={Boolean(message)}
              aria-describedby={describedBy}
              disabled={save.isPending}
              className={cn('min-w-0 flex-1 tabular-nums', item.valueType === VALUE_TYPE.INT && 'max-w-36')}
            />
            {dirty ? (
              <>
                <Button
                  type="button"
                  aria-label={t('settings.save', { key: item.key })}
                  aria-describedby={errorKey ? messageId : undefined}
                  disabled={save.isPending || errorKey !== null}
                  onClick={() => save.mutate(draft.trim())}
                  className="shrink-0 gap-1.5 px-3"
                >
                  {save.isPending ? (
                    <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
                  ) : (
                    <Check aria-hidden="true" />
                  )}
                  {t('settings.saveAction')}
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={t('settings.reset', { key: item.key })}
                  data-tooltip={t('settings.resetShort')}
                  disabled={save.isPending}
                  onClick={() => {
                    setDraft(item.value);
                    setServerError(null);
                  }}
                  className="shrink-0 text-muted-foreground"
                >
                  <RotateCcw aria-hidden="true" />
                </Button>
              </>
            ) : null}
          </div>
        )}
      </TableCell>
      <TableCell className="setting-rule text-caption text-muted-foreground">
        {message ? (
          <p
            id={messageId}
            role={serverError ? 'alert' : undefined}
            aria-live={serverError ? undefined : 'polite'}
            className="text-destructive"
          >
            {message}
          </p>
        ) : isBool ? (
          <p id={messageId} role="status" className="flex items-center gap-2">
            {save.isPending ? (
              <Loader2 aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />
            ) : null}
            {t(save.isPending ? 'settings.saving' : 'settings.autoSave')}
          </p>
        ) : hintKey ? (
          <p id={messageId}>{t(hintKey, params)}</p>
        ) : null}
      </TableCell>
    </TableRow>
  );
}

function SettingGroupRows({ title, items, hidden }: { title: string; items: SettingItem[]; hidden: boolean }) {
  const titleId = useId();
  return (
    <TableBody
      aria-labelledby={titleId}
      hidden={hidden}
      className="border-b border-border last:border-b-0"
    >
      <TableRow className="setting-group bg-surface-hover">
        <th
          id={titleId}
          scope="rowgroup"
          colSpan={COLUMN_COUNT}
          className="px-4 py-1.5 text-left text-caption font-semibold text-ink [@media(pointer:fine)]:h-8"
        >
          {title}
        </th>
      </TableRow>
      {items.map((item) => (
        <SettingRow key={item.key} item={item} />
      ))}
    </TableBody>
  );
}

export function SettingsPage() {
  const { t } = useLanguage();
  const query = useQuery({ queryKey: SETTINGS_KEY, queryFn: settingsApi.list });
  const [category, setCategory] = useState('');
  const categories = (query.data?.groups ?? []).map(({ category: value, items }) => {
    const labelKey = CATEGORY_LABEL_KEY[value];
    return { value, title: labelKey ? t(labelKey) : value, count: items.length, items };
  });
  const active = categories.some(({ value }) => value === category) ? category : '';
  const filters = [
    { value: '', title: t('settings.all'), count: categories.reduce((sum, item) => sum + item.count, 0) },
    ...categories,
  ];

  const asyncCopy = {
    loadingLabel: t('common.loading'),
    emptyTitle: t('settings.empty'),
    filteredEmptyTitle: t('settings.empty'),
    errorTitle: t('common.loadFailed'),
    errorDescription: queryErrorDescription(query.error, t),
    retryLabel: t('common.retry'),
  };

  const toolbar = (
    <>
      <Tabs value={active} onValueChange={setCategory} className="hidden min-w-0 md:block">
        <TabsList aria-label={t('settings.categories')}>
          {filters.map(({ value, title, count }) => (
            <TabsTrigger key={value} value={value}>
              <span>{title}</span> {query.data ? <TabCount>{count}</TabCount> : null}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <label className="flex min-w-0 items-center gap-3 text-control font-medium md:hidden [&>div]:min-w-0 [&>div]:flex-1">
        <span className="shrink-0">{t('settings.categories')}</span>
        <Select value={active} onChange={(event) => setCategory(event.target.value)}>
          {filters.map(({ value, title, count }) => (
            <option key={value} value={value}>{title} ({count})</option>
          ))}
        </Select>
      </label>
    </>
  );

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-[1600px] flex-col gap-4">
      <PageHeader title={t('settings.title')} description={t('settings.description')} />

      <DataTableFrame
        className="setting-directory"
        label={t('settings.tableCaption')}
        toolbar={toolbar}
        scrollKey={active}
        viewportClassName="[@media(pointer:fine)_and_(min-width:90rem)]:max-h-[max(22rem,calc(100dvh-17.75rem))]"
        footer={<p>{t('settings.auditNote')}</p>}
      >
        {query.isPending ? (
          <AsyncState state="loading" {...asyncCopy} />
        ) : query.isError ? (
          <AsyncState state="error" {...asyncCopy} onRetry={() => void query.refetch()} />
        ) : categories.length === 0 ? (
          <AsyncState state="empty" {...asyncCopy} />
        ) : (
          <Table className="setting-table table-fixed">
            <TableCaption className="sr-only">{t('settings.tableCaption')}</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead className="setting-name">{t('settings.column.name')}</TableHead>
                <TableHead className="setting-key">{t('settings.column.key')}</TableHead>
                <TableHead className="setting-value">{t('settings.column.value')}</TableHead>
                <TableHead className="setting-rule">{t('settings.column.rule')}</TableHead>
              </TableRow>
            </TableHeader>
            {categories.map(({ value, title, items }) => (
              <SettingGroupRows key={value} title={title} items={items} hidden={active !== '' && active !== value} />
            ))}
          </Table>
        )}
      </DataTableFrame>
    </div>
  );
}
