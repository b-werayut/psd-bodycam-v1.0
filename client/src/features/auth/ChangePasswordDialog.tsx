import { useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { PasswordInput } from '@/components/ui/password-input';
import { useLanguage } from '@/i18n/useLanguage';
import { apiErrorOf } from '@/lib/apiError';
import { useAppNavigate } from '@/lib/useAppNavigate';
import { useAuthStore } from '@/stores/authStore';
import { authApi } from './auth.api';
import { validateChangePassword, type ChangePasswordValues } from './changePasswordForm';
import { signOutLocally } from './signOutLocally';

const PASSWORD_MAX = 200;
const EMPTY: ChangePasswordValues = { currentPassword: '', newPassword: '', confirmPassword: '' };
const FIELD_ORDER = ['currentPassword', 'newPassword', 'confirmPassword'] as const;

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
    [errorOf(key) ? `change-${key}-error` : null, hint ?? null, serverError ? 'change-error' : null]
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

        <form onSubmit={(event) => void onSubmit(event)} className="flex flex-col gap-4" noValidate>
          {serverError ? (
            <Alert id="change-error" variant="destructive" feedbackScope="form">
              <AlertCircle className="size-4" aria-hidden="true" />
              <AlertDescription className="text-body">{serverError}</AlertDescription>
            </Alert>
          ) : null}

          <FieldGroup>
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
              <FieldError id="change-currentPassword-error">{errorOf('currentPassword')}</FieldError>
            </Field>

            <Field data-invalid={Boolean(errorOf('newPassword')) || undefined}>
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
                aria-invalid={Boolean(errorOf('newPassword'))}
                aria-describedby={describedBy('newPassword', 'change-newPassword-hint')}
              />
              <FieldDescription id="change-newPassword-hint">{t('auth.setup.newPasswordHint')}</FieldDescription>
              <FieldError id="change-newPassword-error">{errorOf('newPassword')}</FieldError>
            </Field>

            <Field data-invalid={Boolean(errorOf('confirmPassword')) || undefined}>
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
                aria-invalid={Boolean(errorOf('confirmPassword'))}
                aria-describedby={describedBy('confirmPassword')}
              />
              <FieldError id="change-confirmPassword-error">{errorOf('confirmPassword')}</FieldError>
            </Field>
          </FieldGroup>

          <DialogFooter>
            <Button type="button" variant="outline" disabled={submitting} onClick={close}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 data-icon="inline-start" className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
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
