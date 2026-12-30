import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Loader2, TriangleAlert } from 'lucide-react';

import { OptionsLoadError, StatusBadge } from '@/components/command-center';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { useLanguage } from '@/i18n/useLanguage';
import { apiErrorOf } from '@/lib/apiError';
import { cn } from '@/lib/utils';
import {
  BULK_MAX,
  bulkCreatable,
  bulkFieldErrors,
  bulkPayload,
  bulkSkipKey,
  bulkSummary,
  canSubmitBulk,
  planBulkCreate,
  type BulkCandidate,
  type BulkOutcome,
  type BulkSkipReason,
} from '../entraBulk';
import type { EntraDirectoryRow } from '../entraSync';
import { usersApi } from '../users.api';
import { useAssignableRoles } from '../useAssignableRoles';
import { EMPLOYEE_CODE_MAX, PHONE_MAX, TEAM_LEADER_ROLE, type UserFormValues } from '../userForm';

const listClassName =
  'divide-y divide-border rounded-lg border border-border px-3 text-sm [overflow-wrap:anywhere] [&>li]:py-2.5';

export function EntraBulkCreateDialog({
  rows,
  onClose,
}: {
  rows: EntraDirectoryRow[];
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const qc = useQueryClient();
  const [plan, setPlan] = useState(() => planBulkCreate(rows));
  const [roleCode, setRoleCode] = useState('');
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [done, setDone] = useState<BulkOutcome[] | null>(null);

  const roles = useAssignableRoles();

  const creatable = bulkCreatable(plan);
  const skipped = plan.filter(
    (candidate): candidate is BulkCandidate & { skip: BulkSkipReason } => Boolean(candidate.skip),
  );
  const summary = done ? bulkSummary(done) : null;
  const tooMany = creatable.length > BULK_MAX;
  const needsPhone = roleCode === TEAM_LEADER_ROLE;
  const editCandidate = (oid: string, change: Partial<UserFormValues>) =>
    setPlan((previous) => previous.map((row) => row.oid === oid
      ? { ...row, values: { ...row.values, ...change } }
      : row));

  async function run() {
    setRunning(true);
    setProgress(0);
    const outcomes: BulkOutcome[] = [];
    for (const candidate of creatable) {
      const base = {
        oid: candidate.oid,
        upn: candidate.upn,
        username: candidate.values.username,
      };
      try {
        await usersApi.create(bulkPayload(candidate, { roleCode }));
        outcomes.push({ ...base, ok: true });
      } catch (cause) {
        outcomes.push({ ...base, ok: false, error: apiErrorOf(cause, t).message });
      }
      setProgress(outcomes.length);
    }
    void qc.invalidateQueries({ queryKey: ['users'] });
    setDone(outcomes);
    setRunning(false);
  }

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !running) onClose();
      }}
    >
      <DialogContent
        closeLabel={t('users.entraSync.bulk.close')}
        className="gap-0 overflow-hidden bg-card p-0 sm:max-w-3xl"
      >
        <DialogHeader className="shrink-0 border-b border-border py-4 pl-5 pr-14">
          <DialogTitle className="text-ink">{t('users.entraSync.bulk.title')}</DialogTitle>
          <DialogDescription className="text-caption leading-5">
            {t('users.entraSync.bulk.description', { count: creatable.length })}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain scroll-py-6 px-5 py-4">
          {done && summary ? (
            <Alert
              feedbackScope="form"
              variant={summary.failed > 0 ? 'destructive' : 'default'}
            >
              {summary.failed > 0 ? (
                <TriangleAlert aria-hidden="true" />
              ) : (
                <CheckCircle2 aria-hidden="true" />
              )}
              <div>
                <AlertTitle>{t('users.entraSync.bulk.doneTitle')}</AlertTitle>
                <AlertDescription>
                  {t('users.entraSync.bulk.doneSummary', {
                    created: summary.created,
                    failed: summary.failed,
                  })}
                </AlertDescription>
              </div>
            </Alert>
          ) : (
            <>
              <Alert feedbackScope="form">
                <TriangleAlert aria-hidden="true" />
                <div>
                  <AlertTitle>{t('users.entraSync.bulk.warnTitle')}</AlertTitle>
                  <AlertDescription>{t('users.entraSync.bulk.warnBody')}</AlertDescription>
                </div>
              </Alert>
              <FormField
                id="entra-bulk-role"
                label={t('users.form.role')}
                error={roles.loadFailed ? <OptionsLoadError onRetry={roles.retry} /> : undefined}
                className="sm:max-w-sm"
              >
                <Select
                  id="entra-bulk-role"
                  value={roleCode}
                  onChange={(event) => setRoleCode(event.target.value)}
                  disabled={roles.isPending || roles.loadFailed || running}
                >
                  <option value="">{t('users.form.select')}</option>
                  {roles.roles.map((role) => (
                    <option key={role.id} value={role.code}>
                      {role.name}
                    </option>
                  ))}
                </Select>
              </FormField>
            </>
          )}

          <section className="flex flex-col gap-1.5">
            <h3 className="text-control font-semibold text-ink">
              {done
                ? t('users.entraSync.bulk.resultTitle', { count: done.length })
                : t('users.entraSync.bulk.listTitle', { count: creatable.length })}
            </h3>
            <ul className={listClassName}>
              {done
                ? done.map((outcome) => (
                    <li key={outcome.oid} className="flex flex-wrap items-baseline gap-x-2">
                      <StatusBadge tone={outcome.ok ? 'success' : 'destructive'}>
                        {t(outcome.ok ? 'users.entraSync.bulk.created' : 'users.entraSync.bulk.failed')}
                      </StatusBadge>
                      <span className="nwl-mono text-xs">{outcome.username}</span>
                      <span className="text-muted-foreground">· {outcome.upn}</span>
                      {outcome.ok ? null : (
                        <span className="w-full text-xs text-destructive">{outcome.error}</span>
                      )}
                    </li>
                  ))
                : creatable.map((candidate) => {
                  const errors = bulkFieldErrors(candidate, { roleCode });
                  return (
                    <li
                      key={candidate.oid}
                      className={cn(
                        'grid gap-2 sm:items-start',
                        needsPhone
                          ? 'sm:grid-cols-[minmax(0,1fr)_minmax(0,11rem)_minmax(0,11rem)]'
                          : 'sm:grid-cols-[minmax(0,1fr)_minmax(0,14rem)]',
                      )}
                    >
                      <div className="flex min-w-0 flex-wrap items-baseline gap-x-1 sm:self-center">
                        <span className="font-semibold text-ink">{candidate.values.username}</span>
                        <span className="text-muted-foreground">
                          · {candidate.upn}
                          {candidate.displayName ? ` · ${candidate.displayName}` : ''}
                        </span>
                      </div>
                      <FormField
                        id={`entra-employee-code-${candidate.oid}`}
                        label={t('users.form.employeeCode')}
                        error={errors.employeeCode ? t(errors.employeeCode) : undefined}
                      >
                        <Input
                          id={`entra-employee-code-${candidate.oid}`}
                          required
                          disabled={running}
                          value={candidate.values.employeeCode}
                          placeholder={t('users.form.employeeCodePlaceholder')}
                          maxLength={EMPLOYEE_CODE_MAX + 10}
                          onChange={(event) => editCandidate(candidate.oid, { employeeCode: event.target.value })}
                        />
                      </FormField>
                      {needsPhone ? (
                        <FormField
                          id={`entra-phone-${candidate.oid}`}
                          label={t('users.form.phone')}
                          error={errors.phone ? t(errors.phone) : undefined}
                        >
                          <Input
                            id={`entra-phone-${candidate.oid}`}
                            type="tel"
                            required
                            disabled={running}
                            value={candidate.values.phone}
                            placeholder={t('users.form.phonePlaceholder')}
                            maxLength={PHONE_MAX}
                            onChange={(event) => editCandidate(candidate.oid, { phone: event.target.value })}
                          />
                        </FormField>
                      ) : null}
                    </li>
                  );
                })}
            </ul>
          </section>

          {!done && skipped.length > 0 ? (
            <section className="flex flex-col gap-1.5">
              <h3 className="text-control font-semibold text-ink">
                {t('users.entraSync.bulk.skippedTitle', { count: skipped.length })}
              </h3>
              <ul className={`${listClassName} text-muted-foreground`}>
                {skipped.map((candidate) => (
                  <li key={candidate.oid}>
                    {candidate.upn}: {t(bulkSkipKey(candidate.skip))}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {!done && tooMany ? (
            <Alert variant="destructive" feedbackScope="form">
              <TriangleAlert aria-hidden="true" />
              <AlertDescription>
                {t('users.entraSync.bulk.tooMany', { max: BULK_MAX })}
              </AlertDescription>
            </Alert>
          ) : null}
        </div>

        <DialogFooter className="shrink-0 flex-row flex-wrap justify-end border-t border-border bg-muted/30 px-4 py-3">
          <Button
            type="button"
            variant={done ? 'default' : 'ghost'}
            onClick={onClose}
            disabled={running}
            className="min-h-11"
          >
            {t(done ? 'common.close' : 'common.cancel')}
          </Button>
          {done ? null : (
            <Button
              type="button"
              onClick={() => void run()}
              disabled={running || !canSubmitBulk(plan, { roleCode })}
              className="min-h-11 gap-2"
            >
              {running ? (
                <Loader2 data-icon="inline-start" aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
              ) : null}
              {running
                ? t('users.entraSync.bulk.running', { done: progress, total: creatable.length })
                : t('users.entraSync.bulk.confirm', { count: creatable.length })}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
