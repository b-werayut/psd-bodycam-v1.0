import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError } from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { LanguageProvider } from '@/i18n/LanguageProvider';
import { translate } from '@/i18n/translate';
import { useAuthStore } from '@/stores/authStore';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { authApi } from './auth.api';
import { ChangePasswordDialog } from './ChangePasswordDialog';
import { signOutLocally } from './signOutLocally';

vi.mock('./auth.api', () => ({ authApi: { changePassword: vi.fn() } }));

const navigate = vi.hoisted(() => vi.fn());
vi.mock('@/lib/useAppNavigate', () => ({ useAppNavigate: () => navigate }));

const t = (key: Parameters<typeof translate>[1]) => translate('th', key);

function UnmountOnSignOut({ onOpenChange }: { onOpenChange: (open: boolean) => void }) {
  const accessToken = useAuthStore((state) => state.accessToken);
  return accessToken ? <ChangePasswordDialog open onOpenChange={onOpenChange} /> : null;
}

function renderDialog(onOpenChange = vi.fn(), unmountOnSignOut = false) {
  window.localStorage.setItem('bodycam.language', 'th');
  render(
    <LanguageProvider>
      <ThemeProvider>
        {unmountOnSignOut ? (
          <UnmountOnSignOut onOpenChange={onOpenChange} />
        ) : (
          <ChangePasswordDialog open onOpenChange={onOpenChange} />
        )}
      </ThemeProvider>
    </LanguageProvider>,
  );
  return onOpenChange;
}

function rejection(status: number, data: Record<string, unknown>) {
  const error = new AxiosError('Request failed');
  error.response = { status, data } as never;
  return error;
}

async function fill(events: ReturnType<typeof userEvent.setup>) {
  await events.type(screen.getByLabelText(t('auth.change.current')), 'Old-Password-1');
  await events.type(screen.getByLabelText(t('auth.setup.newPassword')), 'New-Password-1');
  await events.type(screen.getByLabelText(t('auth.setup.confirmPassword')), 'New-Password-1');
  await events.click(screen.getByRole('button', { name: t('auth.change.submit') }));
}

describe('ChangePasswordDialog', () => {
  beforeEach(() => {
    vi.mocked(authApi.changePassword).mockReset();
    navigate.mockReset();
    useAuthStore.setState({
      accessToken: 'token',
      notice: null,
      user: {
        id: 'u1',
        username: 'operator1',
        firstName: '',
        lastName: '',
        email: '',
        roleCode: 'OPERATOR',
        roleName: '',
        permissions: [],
        hasPassword: true,
      },
    });
  });

  it('does not call the api while the form is invalid', async () => {
    const events = userEvent.setup();
    renderDialog();
    const submit = screen.getByRole('button', { name: t('auth.change.submit') });
    expect(submit).toBeDisabled();
    await events.click(submit);
    expect(authApi.changePassword).not.toHaveBeenCalled();
    const checklist = screen.getByRole('list');
    expect(within(checklist).getByText(`${t('auth.change.lengthRequired')} (0/10)`)).toBeInTheDocument();
    expect(within(checklist).getByText(t('auth.change.matchRequired'))).toBeInTheDocument();
    for (const item of within(checklist).getAllByRole('listitem')) expect(item).toHaveClass('text-muted-foreground');
    expect(screen.getByLabelText(t('auth.setup.confirmPassword')).compareDocumentPosition(checklist))
      .toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(checklist.compareDocumentPosition(submit)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('updates the grouped checklist and input borders while typing and requires 10 characters', async () => {
    const events = userEvent.setup();
    renderDialog();
    const current = screen.getByLabelText(t('auth.change.current'));
    const password = screen.getByLabelText(t('auth.setup.newPassword'));
    const confirmation = screen.getByLabelText(t('auth.setup.confirmPassword'));
    const submit = screen.getByRole('button', { name: t('auth.change.submit') });
    await events.type(password, '123456789');
    await events.type(confirmation, '123456789');
    expect(screen.getByText(`${t('auth.change.lengthRequired')} (9/10)`).closest('li')).toHaveClass('text-destructive');
    expect(password).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText(t('auth.change.matchPassed')).closest('li')).toHaveClass('text-success');
    expect(submit).toBeDisabled();

    await events.type(password, '1');
    expect(screen.getByText(`${t('auth.change.lengthPassed')} (10/10)`).closest('li')).toHaveClass('text-success');
    expect(password).toHaveClass('border-success');
    expect(confirmation).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText(t('auth.change.matchRequired')).closest('li')).toHaveClass('text-destructive');
    await events.type(confirmation, '1');
    expect(confirmation).toHaveClass('border-success');
    expect(submit).toBeDisabled();
    await events.type(current, 'old-password');
    expect(submit).toBeEnabled();

    await events.type(password, '{Backspace}');
    expect(submit).toBeDisabled();
    expect(password).not.toHaveClass('border-success');
    expect(password).toHaveAttribute('aria-invalid', 'true');
    expect(authApi.changePassword).not.toHaveBeenCalled();
  });

  it('keeps the existing same-as-current restriction in the grouped feedback', async () => {
    const events = userEvent.setup();
    renderDialog();
    await events.type(screen.getByLabelText(t('auth.change.current')), 'same-password');
    await events.type(screen.getByLabelText(t('auth.setup.newPassword')), 'same-password');
    await events.type(screen.getByLabelText(t('auth.setup.confirmPassword')), 'same-password');
    expect(within(screen.getByRole('list')).getByText(t('auth.change.sameAsCurrent'))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: t('auth.change.submit') })).toBeDisabled();
  });

  it('guards direct form submission and focuses the first invalid field', () => {
    renderDialog();
    fireEvent.submit(screen.getByRole('button', { name: t('auth.change.submit') }).closest('form') as HTMLFormElement);
    expect(authApi.changePassword).not.toHaveBeenCalled();
    expect(screen.getByLabelText(t('auth.change.current'))).toHaveFocus();
  });

  it('signs out and goes to login with the username on success', async () => {
    const events = userEvent.setup();
    vi.mocked(authApi.changePassword).mockResolvedValue(undefined);
    renderDialog();
    await fill(events);
    await waitFor(() =>
      expect(authApi.changePassword).toHaveBeenCalledWith({ oldPassword: 'Old-Password-1', newPassword: 'New-Password-1' }),
    );
    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith('/login', { replace: true, state: { username: 'operator1' } }),
    );
    expect(useAuthStore.getState().accessToken).toBeNull();
    expect(useAuthStore.getState().notice).toEqual({ key: 'auth.passwordChanged', username: 'operator1' });
  });

  it('still lands on login when the revoke event arrived first', async () => {
    const events = userEvent.setup();
    let resolve: () => void = () => undefined;
    vi.mocked(authApi.changePassword).mockReturnValue(new Promise<void>((done) => (resolve = done)));
    renderDialog(vi.fn(), true);
    await fill(events);
    act(() => signOutLocally({ key: 'auth.passwordChanged' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(useAuthStore.getState().consumeNotice()).toEqual({ key: 'auth.passwordChanged', username: 'operator1' });
    await act(async () => resolve());
    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith('/login', { replace: true, state: { username: 'operator1' } }),
    );
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(useAuthStore.getState().notice).toBeNull();
  });

  it('keeps the notice when the revoke event arrives after the response', async () => {
    const events = userEvent.setup();
    let resolve: () => void = () => undefined;
    vi.mocked(authApi.changePassword).mockReturnValue(new Promise<void>((done) => (resolve = done)));
    renderDialog(vi.fn(), true);
    await fill(events);
    await act(async () => resolve());
    await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
    expect(useAuthStore.getState().consumeNotice()).toEqual({ key: 'auth.passwordChanged', username: 'operator1' });
    act(() => signOutLocally({ key: 'auth.passwordChanged' }));
    expect(useAuthStore.getState().notice).toBeNull();
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it('shows the wrong-current error in the grouped feedback', async () => {
    const events = userEvent.setup();
    vi.mocked(authApi.changePassword).mockRejectedValue(
      rejection(400, { code: 'INVALID_CURRENT_PASSWORD', message: 'x' }),
    );
    renderDialog();
    await fill(events);
    expect(await screen.findByText(t('auth.change.wrongCurrent'))).toBeInTheDocument();
    expect(within(screen.getByRole('list')).getByText(t('auth.change.wrongCurrent'))).toBeInTheDocument();
    expect(screen.getByLabelText(t('auth.change.current'))).toHaveValue('');
    await waitFor(() => expect(screen.getByLabelText(t('auth.change.current'))).toHaveFocus());
    expect(useAuthStore.getState().accessToken).toBe('token');
  });

  it('shows the server message when locked', async () => {
    const events = userEvent.setup();
    const message = 'บัญชีถูกล็อกชั่วคราวเพราะกรอกรหัสผ่านผิดหลายครั้ง ลองใหม่ในอีก 15 นาที';
    vi.mocked(authApi.changePassword).mockRejectedValue(rejection(423, { code: 'ACCOUNT_LOCKED_TEMPORARY', message }));
    renderDialog();
    await fill(events);
    expect(await screen.findByText(message)).toBeInTheDocument();
  });

  it('cannot close while submitting', async () => {
    const events = userEvent.setup();
    vi.mocked(authApi.changePassword).mockReturnValue(new Promise<void>(() => undefined));
    const onOpenChange = renderDialog();
    await fill(events);
    await events.keyboard('{Escape}');
    fireEvent.pointerDown(document.body, { button: 0 });
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(screen.getByRole('button', { name: t('auth.change.submitting') })).toBeDisabled();
    expect(screen.queryByRole('button', { name: t('common.close') })).toBeNull();
    fireEvent.submit(screen.getByRole('button', { name: t('auth.change.submitting') }).closest('form') as HTMLFormElement);
    expect(authApi.changePassword).toHaveBeenCalledTimes(1);
  });

  it('closes on outside click and Escape when idle', async () => {
    const onOpenChange = renderDialog();
    await act(() => new Promise((done) => setTimeout(done, 0)));
    fireEvent.pointerDown(document.body, { button: 0 });
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    onOpenChange.mockClear();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('cancel clears the form and closes', async () => {
    const events = userEvent.setup();
    vi.mocked(authApi.changePassword).mockRejectedValue(
      rejection(400, { code: 'INVALID_CURRENT_PASSWORD', message: 'x' }),
    );
    const onOpenChange = renderDialog();
    await fill(events);
    await screen.findByText(t('auth.change.wrongCurrent'));
    await events.click(screen.getByRole('button', { name: t('common.cancel') }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(screen.queryByText(t('auth.change.wrongCurrent'))).toBeNull();
    expect(screen.getByLabelText(t('auth.setup.newPassword'))).toHaveValue('');
    expect(screen.getByLabelText(t('auth.setup.confirmPassword'))).toHaveValue('');
  });

  it('links the server error to every field and clears it on typing', async () => {
    const events = userEvent.setup();
    vi.mocked(authApi.changePassword).mockRejectedValue(rejection(423, { code: 'ACCOUNT_LOCKED_TEMPORARY', message: 'locked' }));
    renderDialog();
    await fill(events);
    await screen.findByText('locked');
    expect(screen.getByLabelText(t('auth.change.current'))).toHaveAttribute('aria-describedby', 'change-error');
    expect(screen.getByLabelText(t('auth.setup.newPassword'))).toHaveAttribute(
      'aria-describedby',
      'change-length-check change-error',
    );
    await events.type(screen.getByLabelText(t('auth.setup.newPassword')), 'x');
    expect(screen.queryByText('locked')).toBeNull();
    expect(screen.getByLabelText(t('auth.change.current'))).not.toHaveAttribute('aria-describedby');
  });

  it('sends an empty username to login when the store has no user', async () => {
    const events = userEvent.setup();
    vi.mocked(authApi.changePassword).mockResolvedValue(undefined);
    renderDialog();
    useAuthStore.setState({ user: null });
    await fill(events);
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/login', { replace: true, state: { username: '' } }));
  });
});
