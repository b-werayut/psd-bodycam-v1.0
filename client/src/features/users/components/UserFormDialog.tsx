import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, TriangleAlert } from 'lucide-react';

import { OptionsLoadError } from '@/components/command-center';
import { actionToast } from '@/components/ui/action-toast';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { Select } from '@/components/ui/select';
import { useLanguage } from '@/i18n/useLanguage';
import { apiErrorOf } from '@/lib/apiError';
import { useAuthStore } from '@/stores/authStore';
import { useAssignableRoles } from '../useAssignableRoles';
import {
  emptyUserForm,
  employeeRefApplies,
  passwordApplies,
  TEAM_LEADER_ROLE,
  toCreatePayload,
  toUpdatePayload,
  userFormFrom,
  validateUserForm,
  USERNAME_MAX,
  NAME_MAX,
  PHONE_MAX,
  PASSWORD_MAX,
  EMPLOYEE_REF_MAX,
  EMPLOYEE_CODE_MAX,
  type UserFormValues,
} from '../userForm';
import { usersApi, type UserRow } from '../users.api';
import { SetupCodeDialog } from './SetupCodeDialog';

const FIELD_ORDER: ReadonlyArray<readonly [keyof UserFormValues, string]> = [
  ['username', 'user-username'],
  ['roleCode', 'user-role'],
  ['firstName', 'user-firstname'],
  ['lastName', 'user-lastname'],
  ['email', 'user-email'],
  ['phone', 'user-phone'],
  ['employeeCode', 'user-employee-code'],
  ['employeeRef', 'user-employee-ref'],
  ['password', 'user-password'],
];

export function UserFormDialog({
  user,
  prefill,
  onClose,
}: {
  user?: UserRow | undefined;
  prefill?: UserFormValues;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const [returnFocusTo] = useState(() => document.activeElement instanceof HTMLElement ? document.activeElement : null);
  const qc = useQueryClient();
  const mode = user ? 'edit' : 'create';
  const [original] = useState<UserFormValues>(() =>
    user ? userFormFrom(user) : (prefill ?? emptyUserForm()),
  );
  const ssoOnly = !user && Boolean(original.azureObjectId);
  const microsoftLinked = Boolean(original.azureObjectId || user?.azureLinked);
  const entraHint = microsoftLinked ? t('users.form.fromEntraHint') : undefined;
  const [values, setValues] = useState<UserFormValues>(original);
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [usernameTaken, setUsernameTaken] = useState<string | null>(null);
  const [usernameOpen, setUsernameOpen] = useState(!microsoftLinked || (ssoOnly && !original.username));
  const [issued, setIssued] = useState<{ code: string; expiresAt: string; username: string } | null>(null);

  const roles = useAssignableRoles();
  const actorId = useAuthStore((state) => state.user?.id);
  const ownAccount = user !== undefined && user.id === actorId;

  useEffect(() => {
    if (usernameTaken) document.getElementById('user-username')?.focus();
  }, [usernameTaken]);

  const isTeamLeader = values.roleCode === TEAM_LEADER_ROLE;
  const showEmployeeRef = employeeRefApplies(values, original);
  const clearsEmployeeRef = !showEmployeeRef && Boolean(original.employeeRef && values.roleCode);
  const roleHint = ownAccount ? t('users.form.ownRoleLocked') : undefined;
  const errors = validateUserForm(values, {
    requirePassword: mode === 'create',
    requireEmployeeCode: mode === 'create',
    originalEmployeeRef: showEmployeeRef ? original.employeeRef : '',
    requirePhone: mode === 'create' || values.roleCode !== original.roleCode || values.phone.trim() !== original.phone.trim(),
  });
  const hasErrors = Object.keys(errors).length > 0;
  const unchanged = mode === 'edit' && Object.keys(toUpdatePayload(values, original)).length === 0;
  const set = <K extends keyof UserFormValues>(key: K, value: UserFormValues[K]) =>
    setValues((prev) => ({ ...prev, [key]: value }));
  const showPassword = passwordApplies(values);
  const errorOf = (key: keyof UserFormValues) =>
    touched && errors[key] ? t(errors[key]) : undefined;

  const submit = useMutation({
    mutationFn: async () => {
      if (user) return { savedUser: await usersApi.update(user.id, toUpdatePayload(values, original)), setup: null };
      const created = await usersApi.create(toCreatePayload(values));
      const setup =
        created.setupCode && created.setupCodeExpiresAt
          ? { code: created.setupCode, expiresAt: created.setupCodeExpiresAt, username: created.username }
          : null;
      return { savedUser: created, setup };
    },
    onSuccess: ({ savedUser, setup }) => {
      const current = useAuthStore.getState().user;
      if (current && current.id === savedUser.id) {
        useAuthStore.setState({ user: { ...current, username: savedUser.username } });
      }
      void qc.invalidateQueries({ queryKey: ['users'] });
      actionToast.success(
        t(user ? 'users.form.savedToast' : 'users.form.createdToast'),
        t('users.toastBody', { name: values.username.trim().toLowerCase() }),
      );
      if (setup) {
        setIssued(setup);
        return;
      }
      onClose();
    },
    onError: (mutationError) => {
      const info = apiErrorOf(mutationError, t);
      if (info.code === 'USERNAME_TAKEN') {
        setUsernameTaken(info.message);
        setUsernameOpen(true);
      } else setError(info.message);
      actionToast.error(t('users.form.failed'), info.message);
    },
  });

  const save = () => {
    setTouched(true);
    if (hasErrors) {
      for (const [key, id] of FIELD_ORDER) {
        if (errors[key]) {
          document.getElementById(id)?.focus();
          break;
        }
      }
      return;
    }
    setError(null);
    setUsernameTaken(null);
    submit.mutate();
  };

  const passwordNote = isTeamLeader ? t('users.form.teamLeaderPasswordHint') : null;

  if (issued) {
    return <SetupCodeDialog code={issued.code} expiresAt={issued.expiresAt} username={issued.username} onClose={onClose} />;
  }

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !submit.isPending) onClose();
      }}
    >
      <DialogContent closeLabel={t('users.form.close')} className="sm:max-w-2xl"
        onCloseAutoFocus={(event) => {
          if (returnFocusTo?.isConnected) {
            event.preventDefault();
            returnFocusTo.focus({ preventScroll: true });
          }
        }}>
        <DialogHeader>
          <DialogTitle>{t(user ? 'users.form.editTitle' : 'users.form.createTitle')}</DialogTitle>
          <DialogDescription>
            {t(ssoOnly ? 'users.form.entraDescription' : 'users.form.description')}
          </DialogDescription>
        </DialogHeader>

        <DialogBody>
          <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2">
            <FormField
              id="user-username"
              label={t('users.form.username')}
              hint={microsoftLinked ? t(usernameOpen ? 'users.form.usernameUnusable' : 'users.form.usernameLocked') : undefined}
              error={usernameTaken ?? errorOf('username')}
            >
              <Input
                id="user-username"
                placeholder={t('auth.usernamePlaceholder')}
                value={values.username}
                onChange={(e) => {
                  setUsernameTaken(null);
                  set('username', e.target.value);
                }}
                maxLength={USERNAME_MAX + 10}
                autoComplete="off"
                disabled={!usernameOpen}
              />
            </FormField>
            <FormField
              id="user-role"
              label={t('users.form.role')}
              hint={clearsEmployeeRef ? t('users.form.employeeRefCleared') : roleHint}
              error={roles.loadFailed ? <OptionsLoadError onRetry={roles.retry} /> : errorOf('roleCode')}
            >
              <Select
                id="user-role"
                value={values.roleCode}
                onChange={(e) => set('roleCode', e.target.value)}
                disabled={roles.isPending || roles.loadFailed || ownAccount}
              >
                <option value="">{t('users.form.select')}</option>
                {roles.roles.map((role) => (
                  <option key={role.id} value={role.code}>
                    {role.name}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField
              id="user-firstname"
              label={t('users.form.firstName')}
              hint={entraHint}
              error={errorOf('firstName')}
            >
              <Input
                id="user-firstname"
                placeholder={t('users.form.firstNamePlaceholder')}
                value={values.firstName}
                onChange={(e) => set('firstName', e.target.value)}
                maxLength={NAME_MAX}
                disabled={microsoftLinked}
              />
            </FormField>
            <FormField
              id="user-lastname"
              label={t('users.form.lastName')}
              optionalText={microsoftLinked ? undefined : t('common.optional')}
              hint={entraHint}
              error={errorOf('lastName')}
            >
              <Input
                id="user-lastname"
                placeholder={t('users.form.lastNamePlaceholder')}
                value={values.lastName}
                onChange={(e) => set('lastName', e.target.value)}
                maxLength={NAME_MAX}
                disabled={microsoftLinked}
              />
            </FormField>
            <FormField
              id="user-email"
              label={t('users.form.email')}
              optionalText={microsoftLinked ? undefined : t('common.optional')}
              hint={entraHint}
              error={errorOf('email')}
            >
              <Input
                id="user-email"
                type="email"
                placeholder={t('users.form.emailPlaceholder')}
                value={values.email}
                onChange={(e) => set('email', e.target.value)}
                maxLength={255}
                disabled={microsoftLinked}
              />
            </FormField>
            <FormField
              id="user-phone"
              label={t('users.form.phone')}
              optionalText={isTeamLeader ? undefined : t('common.optional')}
              hint={isTeamLeader ? t('users.form.phoneTeamLeaderHint') : undefined}
              error={errorOf('phone')}
            >
              <Input
                id="user-phone"
                type="tel"
                required={isTeamLeader}
                placeholder={t('users.form.phonePlaceholder')}
                autoComplete="tel"
                value={values.phone}
                onChange={(e) => set('phone', e.target.value)}
                maxLength={PHONE_MAX}
              />
            </FormField>
            <FormField
              id="user-employee-code"
              className={showEmployeeRef ? '' : 'sm:col-span-2'}
              label={t('users.form.employeeCode')}
              optionalText={mode === 'edit' ? t('common.optional') : undefined}
              hint={t('users.form.employeeCodeHint')}
              error={errorOf('employeeCode')}
            >
              <Input
                id="user-employee-code"
                required={mode === 'create'}
                placeholder={t('users.form.employeeCodePlaceholder')}
                value={values.employeeCode}
                onChange={(e) => set('employeeCode', e.target.value)}
                maxLength={EMPLOYEE_CODE_MAX + 10}
                autoComplete="off"
                className="nwl-mono"
              />
            </FormField>
            {showEmployeeRef ? (
              <FormField
                id="user-employee-ref"
                label={t('users.form.employeeRef')}
                optionalText={t('common.optional')}
                hint={t('users.form.employeeRefHint')}
                error={errorOf('employeeRef')}
              >
                <Input
                  id="user-employee-ref"
                  placeholder={t('users.form.employeeRefPlaceholder')}
                  value={values.employeeRef}
                  onChange={(e) => set('employeeRef', e.target.value)}
                  maxLength={EMPLOYEE_REF_MAX + 10}
                  autoComplete="off"
                  className="nwl-mono"
                />
              </FormField>
            ) : null}
            {showPassword ? (
              <FormField
                id="user-password"
                label={t('users.form.password')}
                optionalText={mode === 'edit' ? t('common.optional') : undefined}
                hint={
                  <span className="flex items-baseline justify-between gap-3">
                    <span>{t('users.form.passwordHint')}</span>
                    <span className="shrink-0 tabular-nums">{values.password.length}/{PASSWORD_MAX}</span>
                  </span>
                }
                error={errorOf('password')}
                className="sm:col-span-2"
              >
                <PasswordInput
                  id="user-password"
                  showLabel={t('auth.showPassword')}
                  hideLabel={t('auth.hidePassword')}
                  value={values.password}
                  onChange={(e) => set('password', e.target.value)}
                  maxLength={PASSWORD_MAX}
                  autoComplete="new-password"
                />
              </FormField>
            ) : passwordNote ? (
              <p className="text-caption text-muted-foreground sm:col-span-2">{passwordNote}</p>
            ) : null}
          </div>

          {error ? (
            <Alert variant="destructive" feedbackScope="form">
              <TriangleAlert aria-hidden="true" />
              <div>
                <AlertTitle>{t('users.form.failed')}</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </div>
            </Alert>
          ) : null}
        </DialogBody>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={submit.isPending}
          >
            {t('common.cancel')}
          </Button>
          <Button
            type="button"
            disabled={submit.isPending || unchanged}
            onClick={save}
          >
            {submit.isPending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
            {t(user ? 'users.form.save' : 'users.form.create')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
