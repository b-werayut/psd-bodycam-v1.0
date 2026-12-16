import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError } from 'axios';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Toaster } from '@/components/ui/sonner';
import { LanguageProvider } from '@/i18n/LanguageProvider';
import { translate } from '@/i18n/translate';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { authApi } from './auth.api';
import { SetupPasswordForm } from './SetupPasswordForm';

vi.mock('./auth.api', () => ({ authApi: { setupPassword: vi.fn() } }));

const t = (key: Parameters<typeof translate>[1]) => translate('th', key);

function FormHarness() {
  const [loginUsername, setLoginUsername] = useState<string | null>(null);
  return loginUsername !== null
    ? <p data-testid="login">{loginUsername}</p>
    : <SetupPasswordForm onSuccess={setLoginUsername} onBack={setLoginUsername} />;
}

function renderPage() {
  window.localStorage.setItem('bodycam.language', 'th');
  return render(
    <LanguageProvider>
      <ThemeProvider>
        <FormHarness />
        <Toaster />
      </ThemeProvider>
    </LanguageProvider>,
  );
}

function rejection(status: number, data: Record<string, unknown>) {
  const error = new AxiosError('Request failed');
  error.response = { status, data } as never;
  return error;
}

async function fill(events: ReturnType<typeof userEvent.setup>, confirm = 'New-Password-1') {
  await events.type(screen.getByLabelText(t('auth.username')), 'op9');
  await events.type(screen.getByLabelText(t('auth.setup.code')), 'abcd-efgh');
  await events.type(screen.getByLabelText(t('auth.setup.newPassword')), 'New-Password-1');
  await events.type(screen.getByLabelText(t('auth.setup.confirmPassword')), confirm);
  await events.click(screen.getByRole('button', { name: t('auth.setup.submit') }));
}

describe('SetupPasswordForm', () => {
  beforeEach(() => {
    vi.mocked(authApi.setupPassword).mockReset();
  });

  it('shows a mismatch and sends nothing when the two passwords differ', async () => {
    const events = userEvent.setup();
    renderPage();
    await fill(events, 'Other-Password-1');
    expect(screen.getByText(t('auth.setup.mismatch'))).toBeInTheDocument();
    expect(authApi.setupPassword).not.toHaveBeenCalled();
  });

  it('rejects a password shorter than 10 characters before calling the server', async () => {
    const events = userEvent.setup();
    renderPage();
    await events.type(screen.getByLabelText(t('auth.username')), 'op9');
    await events.type(screen.getByLabelText(t('auth.setup.code')), 'ABCDEFGH');
    await events.type(screen.getByLabelText(t('auth.setup.newPassword')), 'short');
    await events.type(screen.getByLabelText(t('auth.setup.confirmPassword')), 'short');
    await events.click(screen.getByRole('button', { name: t('auth.setup.submit') }));
    expect(screen.getByText(t('auth.setup.short'))).toBeInTheDocument();
    expect(authApi.setupPassword).not.toHaveBeenCalled();
  });

  it('sends the code as typed and returns the username on success', async () => {
    const events = userEvent.setup();
    vi.mocked(authApi.setupPassword).mockResolvedValue(undefined);
    renderPage();
    await fill(events);
    await waitFor(() =>
      expect(authApi.setupPassword).toHaveBeenCalledWith({
        username: 'op9',
        setupCode: 'abcd-efgh',
        newPassword: 'New-Password-1',
      }),
    );
    expect(await screen.findByTestId('login')).toHaveTextContent('op9');
    expect(await screen.findByText(t('auth.setup.done'))).toBeInTheDocument();
  });

  it('shows the server message for an invalid code', async () => {
    const events = userEvent.setup();
    vi.mocked(authApi.setupPassword).mockRejectedValue(
      rejection(400, { code: 'SETUP_CODE_INVALID', message: 'ชื่อผู้ใช้หรือรหัสตั้งค่าไม่ถูกต้อง หรือรหัสหมดอายุแล้ว' }),
    );
    renderPage();
    await fill(events);
    expect(await screen.findByRole('alert')).toHaveTextContent('ชื่อผู้ใช้หรือรหัสตั้งค่าไม่ถูกต้อง หรือรหัสหมดอายุแล้ว');
    expect(screen.queryByTestId('login')).toBeNull();
  });

  it('asks to wait after too many attempts', async () => {
    const events = userEvent.setup();
    vi.mocked(authApi.setupPassword).mockRejectedValue(rejection(429, { code: 'RATE_LIMITED', message: 'Too many' }));
    renderPage();
    await fill(events);
    expect(await screen.findByRole('alert')).toHaveTextContent(t('auth.setup.tooMany'));
  });

  it('returns the draft username when going back to login', async () => {
    const events = userEvent.setup();
    renderPage();
    await events.type(screen.getByLabelText(t('auth.username')), 'operator1');
    await events.click(screen.getByRole('button', { name: t('auth.setup.back') }));
    expect(await screen.findByTestId('login')).toHaveTextContent('operator1');
  });
});
