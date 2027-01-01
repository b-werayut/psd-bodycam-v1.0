import { useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, CheckCircle2, Circle, Loader2 } from 'lucide-react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { DIALOG_FORM, Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { PasswordInput } from '@/components/ui/password-input';
import { useLanguage } from '@/i18n/useLanguage';
import { apiErrorOf } from '@/lib/apiError';
import { useAppNavigate } from '@/lib/useAppNavigate';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import { authApi } from './auth.api';
import { validateChangePassword, type ChangePasswordValues } from './changePasswordForm';
import { PASSWORD_MIN } from './passwordRules';
import { signOutLocally } from './signOutLocally';

const PASSWORD_MAX = 200;
const EMPTY: ChangePasswordValues = { currentPassword: '', newPassword: '', confirmPassword: '' };
const FIELD_ORDER = ['currentPassword', 'newPassword', 'confirmPassword'] as const;

const CHECK_LOOK = {
  waiting: { Icon: Circle, className: 'text-muted-foreground' },
  passed: { Icon: CheckCircle2, className: 'text-success' },
  failed: { Icon: AlertCircle, className: 'text-destructive' },
} as const;

function checkState(passed: boolean, judged: boolean): keyof typeof CHECK_LOOK {
  if (passed) return 'passed';
  return judged ? 'failed' : 'waiting';
}

export function ChangePasswordDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useLanguage();
  const navigate = useAppNavigate();

  const [values, setValues] = useState<ChangePasswordValues>(EMPTY);
  const [touched, setTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [wrongCurrent, setWrongCurrent] = useState(false);
  const [focusCurrentRequest, setFocusCurrentRequest] = useState(0);

  useEffect(() => {
    if (focusCurrentRequest > 0) document.getElementById('change-currentPassword')?.focus();
  }, [focusCurrentRequest]);

  const errors = validateChangePassword(values);
  const lengthPassed = values.newPassword.length >= PASSWORD_MIN;
  const matchPassed = Boolean(values.confirmPassword) && values.confirmPassword === values.newPassword;
  const lengthCheck = CHECK_LOOK[checkState(lengthPassed, touched || values.newPassword !== '')];
  const matchCheck = CHECK_LOOK[checkState(matchPassed, touched || values.confirmPassword !== '')];
  const sameAsCurrent = errors.newPassword === 'auth.change.sameAsCurrent';
  const newPasswordInvalid = Boolean(values.newPassword || touched) && Boolean(errors.newPassword);
  const confirmPasswordInvalid = Boolean(values.confirmPassword || touched) && !matchPassed;
  const canSubmit = Object.keys(errors).length === 0 && !wrongCurrent;
  const errorOf = (key: keyof ChangePasswordValues) => {
    if (key === 'currentPassword' && wrongCurrent) return t('auth.change.wrongCurrent');
    return touched && errors[key] ? t(errors[key]) : null;
  };
  const set = (key: keyof ChangePasswordValues, value: string) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    setServerError(null);
    if (key === 'currentPassword') setWrongCurrent(false);
  };

  const close = () => {
    setValues(EMPTY);
    setTouched(false);
    setServerError(null);
    setWrongCurrent(false);
    onOpenChange(false);
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setTouched(true);
    const firstInvalid = FIELD_ORDER.find((key) => errors[key]);
    if (firstInvalid) {
      document.getElementById(`change-${firstInvalid}`)?.focus();
      return;
    }
    const username = useAuthStore.getState().user?.username ?? '';
    setSubmitting(true);
    setServerError(null);
    setWrongCurrent(false);
    try {
      await authApi.changePassword({ oldPassword: values.currentPassword, newPassword: values.newPassword });
      signOutLocally({ key: 'auth.passwordChanged' });
      navigate('/login', { replace: true, state: { username } });
    } catch (cause) {
      const info = apiErrorOf(cause, t);
      if (info.code === 'INVALID_CURRENT_PASSWORD') {
        setWrongCurrent(true);
        setValues((prev) => ({ ...prev, currentPassword: '' }));
        setFocusCurrentRequest((count) => count + 1);
      } else {
        setServerError(info.message);
      }
      setSubmitting(false);
    }
  };

  const describedBy = (key: keyof ChangePasswordValues, hint?: string) =>
    [
      key === 'currentPassword' && errorOf(key) ? 'change-currentPassword-error' : null,
      key === 'newPassword' && sameAsCurrent ? 'change-newPassword-error' : null,
      hint ?? null,
      serverError ? 'change-error' : null,
    ]
      .filter(Boolean)
      .join(' ') || undefined;

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent
        closeLabel={t('common.close')}
        hideClose={submitting}
        onEscapeKeyDown={(event) => {
          if (submitting) event.preventDefault();
        }}
        onInteractOutside={(event) => {
          if (submitting) event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('auth.change.title')}</DialogTitle>
          <DialogDescription>{t('auth.change.description')}</DialogDescription>
        </DialogHeader>

        <form onSubmit={(event) => void onSubmit(event)} className={DIALOG_FORM} noValidate>
          <DialogBody>
            {serverError ? (
              <Alert id="change-error" variant="destructive" feedbackScope="form">
                <AlertCircle aria-hidden="true" />
                <AlertDescription>{serverError}</AlertDescription>
              </Alert>
            ) : null}

            <FieldGroup className="gap-4">
              <Field data-invalid={Boolean(errorOf('currentPassword')) || undefined}>
                <FieldLabel htmlFor="change-currentPassword">{t('auth.change.current')}</FieldLabel>
                <PasswordInput
                  id="change-currentPassword"
                  name="currentPassword"
                  autoComplete="current-password"
                  autoFocus
                  showLabel={t('auth.showPassword')}
                  hideLabel={t('auth.hidePassword')}
                  value={values.currentPassword}
                  onChange={(event) => set('currentPassword', event.target.value)}
                  disabled={submitting}
                  maxLength={PASSWORD_MAX}
                  aria-invalid={Boolean(errorOf('currentPassword'))}
                  aria-describedby={describedBy('currentPassword')}
                />
              </Field>

              <Field data-invalid={newPasswordInvalid || undefined}>
                <FieldLabel htmlFor="change-newPassword">{t('auth.setup.newPassword')}</FieldLabel>
                <PasswordInput
                  id="change-newPassword"
                  name="newPassword"
                  autoComplete="new-password"
                  showLabel={t('auth.showPassword')}
                  hideLabel={t('auth.hidePassword')}
                  value={values.newPassword}
                  onChange={(event) => set('newPassword', event.target.value)}
                  disabled={submitting}
                  maxLength={PASSWORD_MAX}
                  className={cn(values.newPassword && !errors.newPassword && 'border-success focus-visible:ring-success')}
                  aria-invalid={newPasswordInvalid}
                  aria-describedby={describedBy('newPassword', 'change-length-check')}
                />
              </Field>

              <Field data-invalid={confirmPasswordInvalid || undefined}>
                <FieldLabel htmlFor="change-confirmPassword">{t('auth.setup.confirmPassword')}</FieldLabel>
                <PasswordInput
                  id="change-confirmPassword"
                  name="confirmPassword"
                  autoComplete="new-password"
                  showLabel={t('auth.showPassword')}
                  hideLabel={t('auth.hidePassword')}
                  value={values.confirmPassword}
                  onChange={(event) => set('confirmPassword', event.target.value)}
                  disabled={submitting}
                  maxLength={PASSWORD_MAX}
                  className={cn(matchPassed && 'border-success focus-visible:ring-success')}
                  aria-invalid={confirmPasswordInvalid}
                  aria-describedby={describedBy('confirmPassword', 'change-match-check')}
                />
              </Field>
            </FieldGroup>

            <ul className="space-y-1.5 text-control" aria-live="polite" aria-atomic="true">
              <li
                id="change-length-check"
                className={cn('flex items-start gap-2', lengthCheck.className)}
              >
                <lengthCheck.Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>
                  {t(lengthPassed ? 'auth.change.lengthPassed' : 'auth.change.lengthRequired')}{' '}
                  ({values.newPassword.length}/{PASSWORD_MIN})
                </span>
              </li>
              <li
                id="change-match-check"
                className={cn('flex items-start gap-2', matchCheck.className)}
              >
                <matchCheck.Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>{t(matchPassed ? 'auth.change.matchPassed' : 'auth.change.matchRequired')}</span>
              </li>
              {sameAsCurrent ? (
                <li id="change-newPassword-error" className="flex items-start gap-2 text-destructive">
                  <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <span>{t('auth.change.sameAsCurrent')}</span>
                </li>
              ) : null}
              {errorOf('currentPassword') ? (
                <li id="change-currentPassword-error" className="flex items-start gap-2 text-destructive">
                  <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <span>{errorOf('currentPassword')}</span>
                </li>
              ) : null}
            </ul>
          </DialogBody>

          <DialogFooter>
            <Button type="button" variant="outline" disabled={submitting} onClick={close}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={submitting || !canSubmit}>
              {submitting ? (
                <>
                  <Loader2 className="animate-spin" aria-hidden="true" />
                  {t('auth.change.submitting')}
                </>
              ) : (
                t('auth.change.submit')
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
