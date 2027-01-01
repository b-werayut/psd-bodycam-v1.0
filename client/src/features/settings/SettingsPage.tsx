import { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Loader2, RotateCcw, TriangleAlert } from 'lucide-react';

import { AsyncState, DataPanel, PageHeader } from '@/components/command-center';
import { actionToast } from '@/components/ui/action-toast';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useLanguage } from '@/i18n/useLanguage';
import { cn } from '@/lib/utils';
import { apiErrorOf } from '@/lib/apiError';
import { queryErrorDescription } from '@/lib/queryErrorCopy';
import { CATEGORY_LABEL_KEY, boundHint, isTruthySetting, validateSettingInput } from './settingForm';
import { SETTINGS_KEY, VALUE_TYPE, settingsApi, type SettingGroup, type SettingItem } from './settings.api';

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
  const serverErrorId = `${baseId}-server`;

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

  const changed = !isBool && dirty;
  const describedBy =
    [
      isBool ? `${baseId}-auto` : null,
      errorKey || hintKey ? messageId : null,
      serverError ? serverErrorId : null,
    ]
      .filter(Boolean)
      .join(' ') || undefined;

  return (
    <div
      className={cn(
        'grid min-w-0 gap-2 border-b border-border px-4 py-2.5 transition-colors last:border-b-0 focus-within:bg-surface-hover motion-reduce:transition-none sm:grid-cols-[minmax(0,1fr)_18rem] sm:items-center sm:gap-4 [overflow-wrap:anywhere]',
        changed && 'bg-accent/50 focus-within:bg-accent/50',
      )}
    >
      <div className="min-w-0">
        <label htmlFor={`${baseId}-value`} className="block text-control font-medium">
          {item.description || item.key}
        </label>
        {item.description ? (
          <p className="nwl-mono text-caption text-muted-foreground">{item.key}</p>
        ) : null}
      </div>

      <div className="flex min-w-0 flex-col gap-1">
        {isBool ? (
          <div className="flex flex-wrap items-center gap-x-3">
            <label className="flex min-h-11 cursor-pointer items-center gap-2.5 [@media(pointer:fine)]:min-h-9">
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
              <span className="text-control">
                {t(isTruthySetting(draft) ? 'settings.enabled' : 'settings.disabled')}
              </span>
            </label>
            <span id={`${baseId}-auto`} className="flex items-center gap-2 text-caption text-muted-foreground" role="status">
              {save.isPending ? (
                <Loader2 aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />
              ) : null}
              {t(save.isPending ? 'settings.saving' : 'settings.autoSave')}
            </span>
          </div>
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
              aria-invalid={Boolean(errorKey || serverError)}
              aria-describedby={describedBy}
              disabled={save.isPending}
              className={cn('min-w-0 flex-1 tabular-nums', hintKey && 'max-w-28 sm:max-w-36')}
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
            ) : hintKey && !errorKey ? (
              <span id={messageId} className="flex-1 whitespace-nowrap pl-1 text-caption tabular-nums text-muted-foreground">
                {t(hintKey, params)}
              </span>
            ) : null}
          </div>
        )}

        {errorKey ? (
          <p id={messageId} aria-live="polite" className="text-caption text-destructive">
            {t(errorKey, params)}
          </p>
        ) : dirty && hintKey ? (
          <p id={messageId} className="text-caption text-muted-foreground">
            {t(hintKey, params)}
          </p>
        ) : null}
        {serverError ? (
          <p id={serverErrorId} role="alert" className="text-caption text-destructive">
            {serverError}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function SettingsGroups({ groups }: { groups: SettingGroup[] }) {
  const { t } = useLanguage();
  const [category, setCategory] = useState('');
  const active = groups.some((group) => group.category === category) ? category : '';
  const categories = groups.map(({ category, items }) => {
    const labelKey = CATEGORY_LABEL_KEY[category];
    return { value: category, title: labelKey ? t(labelKey) : category, count: items.length, items };
  });
  const filters = [
    { value: '', title: t('settings.all'), count: categories.reduce((sum, item) => sum + item.count, 0) },
    ...categories,
  ];

  return (
    <div className={cn('flex min-w-0 flex-col gap-4', groups.length > 1 && 'lg:grid lg:grid-cols-[13.5rem_minmax(0,1fr)] lg:items-start lg:gap-6')}>
      {groups.length > 1 ? (
        <>
          <Tabs value={active} onValueChange={setCategory} orientation="vertical" className="sticky top-5 hidden lg:block">
            <TabsList variant="rail" aria-label={t('settings.categories')}>
              {filters.map(({ value, title, count }) => (
                <TabsTrigger key={value} variant="rail" value={value} className="whitespace-normal [overflow-wrap:anywhere]">
                  {title}
                  <span className="text-caption font-normal tabular-nums">{count}</span>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <label className="flex min-w-0 items-center gap-3 text-control font-medium lg:hidden [&>div]:min-w-0 [&>div]:flex-1">
            <span className="shrink-0">{t('settings.categories')}</span>
            <Select value={active} onChange={(event) => setCategory(event.target.value)}>
              {filters.map(({ value, title, count }) => (
                <option key={value} value={value}>{title} ({count})</option>
              ))}
            </Select>
          </label>
        </>
      ) : null}
      <div className="flex min-w-0 flex-col gap-4">
        {categories.map(({ value, title, items }) => (
          <div key={value} hidden={Boolean(active && active !== value)}>
            <DataPanel
              title={title}
              className="[overflow-wrap:anywhere]"
              contentClassName="p-0"
            >
              {items.map((item) => (
                <SettingRow key={item.key} item={item} />
              ))}
            </DataPanel>
          </div>
        ))}
      </div>
    </div>
  );
}

export function SettingsPage() {
  const { t } = useLanguage();
  const query = useQuery({ queryKey: SETTINGS_KEY, queryFn: settingsApi.list });
  const groups = query.data?.groups ?? [];

  const asyncCopy = {
    loadingLabel: t('common.loading'),
    emptyTitle: t('settings.empty'),
    filteredEmptyTitle: t('settings.empty'),
    errorTitle: t('common.loadFailed'),
    errorDescription: queryErrorDescription(query.error, t),
    retryLabel: t('common.retry'),
  };

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-[1200px] flex-col gap-4">
      <PageHeader title={t('settings.title')} description={t('settings.description')} />

      <Alert role="note" feedbackScope="operational">
        <TriangleAlert aria-hidden="true" className="!text-warning-foreground" />
        <AlertTitle>{t('settings.warnTitle')}</AlertTitle>
        <AlertDescription className="text-muted-foreground">{t('settings.warnBody')}</AlertDescription>
      </Alert>

      {query.isPending ? (
        <AsyncState state="loading" loadingVariant="form" framed {...asyncCopy} className="min-h-72" />
      ) : query.isError ? (
        <AsyncState state="error" framed {...asyncCopy} onRetry={() => void query.refetch()} />
      ) : groups.length === 0 ? (
        <AsyncState state="empty" framed {...asyncCopy} />
      ) : (
        <SettingsGroups groups={groups} />
      )}
    </div>
  );
}
