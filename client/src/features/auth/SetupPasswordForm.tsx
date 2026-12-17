import { useState, type FormEvent } from 'react';
import { AlertCircle, ArrowLeft, ArrowRight, CheckCircle2, KeyRound, Loader2, ShieldKeyhole } from 'lucide-react';

import { actionToast } from '@/components/ui/action-toast';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import type { TranslationKey } from '@/i18n/locales/th';
import { useLanguage } from '@/i18n/useLanguage';
import { apiErrorOf } from '@/lib/apiError';
import { authApi } from './auth.api';
import { PASSWORD_MIN } from './passwordRules';

const PASSWORD_MAX = 200;
const FIELD_CLASS =
  'auth-glass-field h-[46px] rounded-lg border border-input px-3.5 text-field focus:outline-none focus:ring-[3px] focus:ring-ring/65 focus:ring-offset-2 [@media(pointer:fine)]:h-[46px] [@media(pointer:fine)]:min-h-[46px]';

type FormValues = { username: string; setupCode: string; newPassword: string; confirmPassword: string };
type FieldKey = keyof FormValues;
type RequestState = 'idle' | 'sending' | 'sent';

function validate(values: FormValues): Partial<Record<FieldKey, TranslationKey>> {
  const errors: Partial<Record<FieldKey, TranslationKey>> = {};
  if (!values.username.trim()) errors.username = 'auth.setup.required';
  if (!values.setupCode.trim()) errors.setupCode = 'auth.setup.required';
  if (!values.newPassword) errors.newPassword = 'auth.setup.required';
  else if (values.newPassword.length < PASSWORD_MIN) errors.newPassword = 'auth.setup.short';
  if (!values.confirmPassword) errors.confirmPassword = 'auth.setup.required';
  else if (values.confirmPassword !== values.newPassword) errors.confirmPassword = 'auth.setup.mismatch';
  return errors;
}

export function SetupPasswordForm({
  initialUsername = '',
  titleId = 'setup-title',
  autoFocus = true,
  onSuccess,
  onBack,
}: {
  initialUsername?: string;
  titleId?: string;
  autoFocus?: boolean;
  onSuccess: (username: string) => void;
  onBack: (username: string) => void;
}) {
  const { t } = useLanguage();

  const [values, setValues] = useState<FormValues>({ username: initialUsername, setupCode: '', newPassword: '', confirmPassword: '' });
  const [touched, setTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [requestState, setRequestState] = useState<RequestState>('idle');
  const [requestError, setRequestError] = useState<string | null>(null);

  const errors = validate(values);
  const errorOf = (key: FieldKey) => (touched && errors[key] ? t(errors[key]) : null);
  const set = (key: FieldKey, value: string) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    setServerError(null);
    if (key === 'username') {
      setRequestError(null);
      setRequestState((prev) => (prev === 'sent' ? 'idle' : prev));
    }
  };

  const requestCode = async () => {
    const username = values.username.trim();
    if (!username) {
      setRequestError(t('auth.setup.requestUsernameFirst'));
      document.getElementById('setup-username')?.focus();
      return;
    }
    setRequestState('sending');
    setRequestError(null);
    try {
      await authApi.requestSetupCode(username);
      setRequestState('sent');
    } catch (cause) {
      const info = apiErrorOf(cause, t);
      setRequestError(info.status === 429 ? t('auth.setup.requestTooMany') : info.message);
      setRequestState('idle');
    }
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setTouched(true);
    const firstInvalid = (['username', 'setupCode', 'newPassword', 'confirmPassword'] as const).find((key) => errors[key]);
    if (firstInvalid) {
      document.getElementById(`setup-${firstInvalid}`)?.focus();
      return;
    }
    setSubmitting(true);
    setServerError(null);
    const username = values.username.trim();
    try {
      await authApi.setupPassword({ username, setupCode: values.setupCode.trim(), newPassword: values.newPassword });
      actionToast.success(t('auth.setup.done'));
      onSuccess(username);
    } catch (cause) {
      const info = apiErrorOf(cause, t);
      setServerError(info.status === 429 ? t('auth.setup.tooMany') : info.message);
      setSubmitting(false);
    }
  };

  const describedBy = (key: FieldKey, hint?: string) =>
    [errorOf(key) ? `setup-${key}-error` : null, hint ?? null, serverError ? 'setup-error' : null]
      .filter(Boolean)
      .join(' ') || undefined;

  return (
    <>
      <div className="auth-login-card-body auth-setup-card-body px-6 sm:px-8">
        <header className="auth-login-card-header auth-setup-card-header text-center">
          <div className="flex items-center justify-center gap-2.5">
            <KeyRound className="size-5 shrink-0 text-primary" strokeWidth={1.5} aria-hidden="true" />
            <h1 id={titleId} className="auth-login-title text-balance font-semibold">
              {t('auth.setup.title')}
            </h1>
          </div>
          <p className="mx-auto mt-1 text-balance text-sm font-medium text-muted-foreground">
            {t('auth.setup.description')}
          </p>
        </header>

        <form onSubmit={(event) => void onSubmit(event)} className="auth-login-password-form flex flex-col gap-3" noValidate>
          {serverError ? (
            <Alert id="setup-error" variant="destructive" feedbackScope="form">
              <AlertCircle className="size-4" aria-hidden="true" />
              <AlertDescription className="text-body">{serverError}</AlertDescription>
            </Alert>
          ) : null}

          <FieldGroup className="gap-3">
            <Field data-invalid={Boolean(errorOf('username')) || undefined}>
              <FieldLabel htmlFor="setup-username">{t('auth.username')}</FieldLabel>
              <Input
                id="setup-username"
                name="username"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                autoFocus={autoFocus}
                placeholder={t('auth.usernamePlaceholder')}
                value={values.username}
                onChange={(event) => set('username', event.target.value)}
                disabled={submitting}
                maxLength={100}
                aria-invalid={Boolean(errorOf('username'))}
                aria-describedby={describedBy('username')}
                className={FIELD_CLASS}
              />
              <FieldError id="setup-username-error">{errorOf('username')}</FieldError>
            </Field>

            <Field data-invalid={Boolean(errorOf('setupCode')) || undefined}>
              <FieldLabel htmlFor="setup-setupCode">{t('auth.setup.code')}</FieldLabel>
              <Input
                id="setup-setupCode"
                name="setupCode"
                autoComplete="one-time-code"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder={t('auth.setup.codePlaceholder')}
                value={values.setupCode}
                onChange={(event) => set('setupCode', event.target.value)}
                disabled={submitting}
                maxLength={40}
                aria-invalid={Boolean(errorOf('setupCode'))}
                aria-describedby={describedBy('setupCode')}
                className={`${FIELD_CLASS} nwl-mono uppercase tracking-widest`}
              />
              <FieldError id="setup-setupCode-error">{errorOf('setupCode')}</FieldError>
            </Field>

            <Field data-invalid={Boolean(errorOf('newPassword')) || undefined}>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <FieldLabel htmlFor="setup-newPassword">{t('auth.setup.newPassword')}</FieldLabel>
                <FieldDescription id="setup-newPassword-hint">{t('auth.setup.newPasswordHint')}</FieldDescription>
              </div>
              <PasswordInput
                id="setup-newPassword"
                name="newPassword"
                autoComplete="new-password"
                showLabel={t('auth.showPassword')}
                hideLabel={t('auth.hidePassword')}
                value={values.newPassword}
                onChange={(event) => set('newPassword', event.target.value)}
                disabled={submitting}
                maxLength={PASSWORD_MAX}
                aria-invalid={Boolean(errorOf('newPassword'))}
                aria-describedby={describedBy('newPassword', 'setup-newPassword-hint')}
                className={FIELD_CLASS}
              />
              <FieldError id="setup-newPassword-error">{errorOf('newPassword')}</FieldError>
            </Field>

            <Field data-invalid={Boolean(errorOf('confirmPassword')) || undefined}>
              <FieldLabel htmlFor="setup-confirmPassword">{t('auth.setup.confirmPassword')}</FieldLabel>
              <PasswordInput
                id="setup-confirmPassword"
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
                className={FIELD_CLASS}
              />
              <FieldError id="setup-confirmPassword-error">{errorOf('confirmPassword')}</FieldError>
            </Field>
          </FieldGroup>

          <Button type="submit" variant="auth" size="xl" disabled={submitting} className="w-full">
            {submitting ? (
              <>
                <Loader2 data-icon="inline-start" className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
                {t('auth.setup.submitting')}
              </>
            ) : (
              t('auth.setup.submit')
            )}
          </Button>
        </form>

        <section aria-labelledby="setup-request-title" className="mt-4 flex flex-col gap-2 border-t pt-3 text-center">
          <h2 id="setup-request-title" className="text-caption font-medium text-muted-foreground">
            {t('auth.setup.requestTitle')}
          </h2>
          {requestState === 'sent' ? (
            <Alert role="status" feedbackScope="form" className="border-success/30 bg-success/10 text-left [&>svg]:text-success">
              <CheckCircle2 className="size-4" aria-hidden="true" />
              <AlertDescription className="text-body">{t('auth.setup.requestSent')}</AlertDescription>
            </Alert>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="lg"
              className="auth-setup-request-action min-h-11 w-full gap-2.5 whitespace-normal rounded-xl px-3 py-2.5 text-sm font-medium"
              disabled={submitting || requestState === 'sending'}
              aria-describedby={requestError ? 'setup-request-error' : undefined}
              onClick={() => void requestCode()}
            >
              {requestState === 'sending' ? (
                <>
                  <Loader2 data-icon="inline-start" className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
                  <span className="min-w-0 text-center leading-5">{t('auth.setup.requesting')}</span>
                </>
              ) : (
                <>
                  <ShieldKeyhole className="size-4" strokeWidth={1.5} aria-hidden="true" />
                  <span className="min-w-0 text-center leading-5">{t('auth.setup.request')}</span>
                  <ArrowRight className="size-4" strokeWidth={1.5} aria-hidden="true" />
                </>
              )}
            </Button>
          )}
          {requestError ? (
            <p id="setup-request-error" role="alert" className="text-caption text-destructive">
              {requestError}
            </p>
          ) : null}
        </section>
      </div>

      <footer className="auth-login-card-footer auth-setup-card-footer border-t px-6 text-center sm:px-8">
        <button
          type="button"
          onClick={() => onBack(values.username)}
          disabled={submitting}
          className="inline-flex min-h-11 items-center gap-2 text-caption font-medium text-muted-foreground underline-offset-4 hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          {t('auth.setup.back')}
        </button>
      </footer>
    </>
  );
}
