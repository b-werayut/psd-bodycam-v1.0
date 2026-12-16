import { act, fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { translate } from '@/i18n/translate';
import { formatDateTime } from '@/lib/time';
import { renderWithProviders } from '../testUtils';
import { SetupCodeDialog } from './SetupCodeDialog';

const EXPIRES = '2026-12-19T03:00:00.000Z';

function renderDialog(onClose = vi.fn()) {
  renderWithProviders(<SetupCodeDialog code="ABCD-EFGH" expiresAt={EXPIRES} username="op9" onClose={onClose} />);
  return onClose;
}

describe('SetupCodeDialog', () => {
  it('shows the code once with its expiry and the one-time warning', () => {
    renderDialog();
    const dialog = screen.getByRole('dialog', { name: translate('th', 'users.setup.dialogTitle') });
    expect(dialog).toHaveTextContent('ABCD-EFGH');
    expect(dialog).toHaveTextContent(translate('th', 'users.setup.dialogBody', { name: 'op9' }));
    expect(dialog).toHaveTextContent(translate('th', 'users.setup.expires', { time: formatDateTime(EXPIRES, 'th') }));
    expect(dialog).toHaveTextContent(translate('th', 'users.setup.onceWarning'));
  });

  it('copies the formatted code', async () => {
    const events = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    renderDialog();
    await events.click(screen.getByRole('button', { name: translate('th', 'users.setup.copy') }));
    expect(writeText).toHaveBeenCalledWith('ABCD-EFGH');
    expect(await screen.findByRole('button', { name: translate('th', 'users.setup.copied') })).toBeInTheDocument();
  });

  it('says so when the clipboard refuses', async () => {
    const events = userEvent.setup();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('NotAllowedError'));
    renderDialog();
    await events.click(screen.getByRole('button', { name: translate('th', 'users.setup.copy') }));
    expect(await screen.findByText(translate('th', 'users.setup.copyFailed'))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: translate('th', 'users.setup.copied') })).toBeNull();
  });

  it('ignores Escape and closes only with the saved button', async () => {
    const events = userEvent.setup();
    const onClose = renderDialog();
    await events.keyboard('{Escape}');
    await act(() => new Promise((done) => setTimeout(done, 0)));
    fireEvent.pointerDown(document.body, { button: 0 });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: translate('th', 'users.form.close') })).toBeNull();
    await events.click(screen.getByRole('button', { name: translate('th', 'users.setup.done') }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
