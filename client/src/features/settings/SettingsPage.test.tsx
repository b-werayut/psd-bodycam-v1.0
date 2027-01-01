import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { TranslationKey } from '@/i18n/locales/th';
import { translate } from '@/i18n/translate';
import { api } from '@/lib/apiClient';
import { apiError, renderWithProviders, signIn, signOut } from '@/test/renderPage';
import { SettingsPage } from './SettingsPage';

vi.mock('@/lib/apiClient', () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

const t = (key: TranslationKey, params?: Record<string, string | number>) =>
  translate('th', key, params);

const BOOL_ITEM = {
  key: 'matching.auto-link',
  value: 'false',
  valueType: 3,
  description: 'จับคู่ใบงานอัตโนมัติ',
};

const SETTINGS = {
  groups: [
    {
      category: 'auth',
      items: [
        {
          key: 'auth.max-failed-logins',
          value: '5',
          valueType: 2,
          description: 'จำนวนครั้งที่ล็อกอินผิดได้',
          min: 3,
          max: 20,
        },
        {
          key: 'auth.lockout-minutes',
          value: '15',
          valueType: 2,
          description: 'ระยะเวลาล็อกบัญชี (นาที)',
          min: 1,
          max: 1440,
        },
      ],
    },
    {
      category: 'matching',
      items: [
        { key: 'matching.x', value: 'abc', valueType: 1, description: 'ตัวอย่าง' },
        BOOL_ITEM,
      ],
    },
  ],
  total: 4,
};

beforeEach(() => {
  for (const fn of [api.get, api.post, api.patch, api.put, api.delete]) vi.mocked(fn).mockReset();
  vi.mocked(api.get).mockResolvedValue({ data: SETTINGS });
  signIn(['settings:manage']);
});
afterEach(signOut);

const input = (key: string) => screen.getByLabelText(t('settings.valueOf', { key }));
const saveBtn = (key: string) => screen.getByRole('button', { name: t('settings.save', { key }) });
const authPanel = () => screen.findByRole('rowgroup', { name: t('settings.category.auth') });
const matchingPanel = () => screen.findByRole('rowgroup', { name: 'matching' });
const toggle = (key: string) =>
  screen.getByRole('checkbox', { name: t('settings.toggle', { key }) });

describe('SettingsPage', () => {
  it('focuses the setting control when its visible description is selected', async () => {
    renderWithProviders(<SettingsPage />);
    await authPanel();
    await userEvent.click(screen.getByText('จำนวนครั้งที่ล็อกอินผิดได้'));
    expect(input('auth.max-failed-logins')).toHaveFocus();
  });

  it('groups settings by category, with raw code for unknown categories', async () => {
    renderWithProviders(<SettingsPage />);
    expect(await authPanel()).toBeInTheDocument();
    expect(screen.getByRole('rowgroup', { name: 'matching' })).toBeInTheDocument();
    expect(input('auth.max-failed-logins')).toHaveValue('5');
    expect(api.get).toHaveBeenCalledWith('/settings');
  });

  it('preserves unsaved values when switching categories and returning to all settings', async () => {
    const user = userEvent.setup();
    renderWithProviders(<SettingsPage />);
    await authPanel();
    const field = input('auth.max-failed-logins');
    await user.clear(field);
    await user.type(field, '8');
    await user.click(screen.getByRole('tab', { name: /matching/ }));
    expect(screen.queryByRole('rowgroup', { name: t('settings.category.auth') })).toBeNull();
    expect(await matchingPanel()).toBeVisible();
    expect(screen.getByText(t('settings.autoSave'))).toBeVisible();
    await user.selectOptions(screen.getByRole('combobox', { name: t('settings.categories') }), '');
    expect(await authPanel()).toBeVisible();
    expect(input('auth.max-failed-logins')).toHaveValue('8');
    expect(saveBtn('auth.max-failed-logins')).toBeEnabled();
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('shows a value another admin changed, and keeps the one being typed', async () => {
    const user = userEvent.setup();
    const changed = {
      ...SETTINGS,
      groups: SETTINGS.groups.map((group) => ({
        ...group,
        items: group.items.map((item) =>
          item.key === 'auth.lockout-minutes' ? { ...item, value: '30' }
            : item.key === 'auth.max-failed-logins' ? { ...item, value: '6' }
              : item.key === 'matching.x' ? { ...item, value: 'def' } : item),
      })),
    };
    renderWithProviders(<SettingsPage />);
    await authPanel();
    await user.clear(input('auth.max-failed-logins'));
    await user.type(input('auth.max-failed-logins'), '8');
    vi.mocked(api.get).mockResolvedValue({ data: changed });
    vi.mocked(api.patch).mockResolvedValue({ data: { key: 'matching.x', value: 'def', valueType: 1, description: 'ตัวอย่าง' } });
    await user.clear(input('matching.x'));
    await user.type(input('matching.x'), 'def');
    await user.click(saveBtn('matching.x'));

    await waitFor(() => expect(input('auth.lockout-minutes')).toHaveValue('30'));
    expect(input('auth.max-failed-logins')).toHaveValue('8');
    expect(input('matching.x')).toHaveValue('def');
  });

  it('shows an inline error and disables save with the reason when out of range', async () => {
    renderWithProviders(<SettingsPage />);
    await authPanel();
    const field = input('auth.max-failed-logins');
    await userEvent.clear(field);
    await userEvent.type(field, '2');

    const reason = t('settings.error.min', { min: 3, max: 20 });
    expect(await screen.findByText(reason)).toBeInTheDocument();
    expect(field).toHaveAttribute('aria-invalid', 'true');
    const save = saveBtn('auth.max-failed-logins');
    expect(save).toBeDisabled();
    expect(save).toHaveAccessibleDescription(new RegExp(reason));
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('saves a valid value with PATCH and shows a success toast', async () => {
    vi.mocked(api.patch).mockResolvedValue({
      data: { ...SETTINGS.groups[0].items[0], value: '8' },
    });
    renderWithProviders(<SettingsPage />);
    await authPanel();
    const field = input('auth.max-failed-logins');
    await userEvent.clear(field);
    await userEvent.type(field, '8');
    await userEvent.click(saveBtn('auth.max-failed-logins'));

    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith('/settings/auth.max-failed-logins', { value: '8' }),
    );
    expect(await screen.findByText(t('settings.savedToast'))).toBeInTheDocument();
  });

  it('shows the server SETTING_OUT_OF_RANGE message inline', async () => {
    const message = 'ค่าต้องอยู่ระหว่าง 3 ถึง 20';
    vi.mocked(api.patch).mockRejectedValue(
      apiError(400, { statusCode: 400, code: 'SETTING_OUT_OF_RANGE', message }),
    );
    renderWithProviders(<SettingsPage />);
    const panel = await authPanel();
    const field = input('auth.max-failed-logins');
    await userEvent.clear(field);
    await userEvent.type(field, '9');
    await userEvent.click(saveBtn('auth.max-failed-logins'));

    expect(await within(panel).findByRole('alert')).toHaveTextContent(message);
  });

  it('bool: toggling saves "true" with PATCH and shows a success toast', async () => {
    vi.mocked(api.patch).mockResolvedValue({ data: { ...BOOL_ITEM, value: 'true' } });
    renderWithProviders(<SettingsPage />);
    await matchingPanel();
    expect(toggle('matching.auto-link')).not.toBeChecked();

    await userEvent.click(toggle('matching.auto-link'));

    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith('/settings/matching.auto-link', { value: 'true' }),
    );
    expect(await screen.findByText(t('settings.savedToast'))).toBeInTheDocument();
    expect(toggle('matching.auto-link')).toBeChecked();
  });

  it('bool: a failed save reverts the checkbox to the server value, with toast + inline alert', async () => {
    const message = 'บันทึกค่าไม่ได้ในขณะนี้';
    vi.mocked(api.patch).mockRejectedValue(
      apiError(409, { statusCode: 409, code: 'SETTING_LOCKED', message }),
    );
    renderWithProviders(<SettingsPage />);
    const panel = await matchingPanel();

    await userEvent.click(toggle('matching.auto-link'));

    expect(await within(panel).findByRole('alert')).toHaveTextContent(message);
    expect((await screen.findAllByText(t('settings.saveFailed'))).length).toBeGreaterThan(0);
    expect(toggle('matching.auto-link')).not.toBeChecked();
    expect(within(panel).getByText(t('settings.disabled'))).toBeInTheDocument();
  });

  it('shows a load error with retry', async () => {
    vi.mocked(api.get).mockRejectedValueOnce(apiError(500, { message: 'x' }));
    renderWithProviders(<SettingsPage />);
    expect(await screen.findByText(t('common.loadFailed'))).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: t('common.retry') }));
    expect(await authPanel()).toBeInTheDocument();
  });

  it('shows the empty state when the server has no settings', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { groups: [], total: 0 } });
    renderWithProviders(<SettingsPage />);
    expect(await screen.findByText(t('settings.empty'))).toBeInTheDocument();
  });

  it('labels a setting by its key when it has no description and an empty value has no placeholder', async () => {
    vi.mocked(api.get).mockResolvedValue({
      data: {
        groups: [{ category: 'matching', items: [{ key: 'matching.note', value: '', valueType: 1, description: '' }] }],
        total: 1,
      },
    });
    renderWithProviders(<SettingsPage />);
    await matchingPanel();
    expect(screen.getByText('matching.note', { selector: 'label' })).toBeInTheDocument();
    expect(input('matching.note')).not.toHaveAttribute('placeholder');
  });

  it('reset puts the server value back and hides the save buttons', async () => {
    renderWithProviders(<SettingsPage />);
    await authPanel();
    const field = input('auth.max-failed-logins');
    await userEvent.clear(field);
    await userEvent.type(field, '99');
    expect(saveBtn('auth.max-failed-logins')).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: t('settings.reset', { key: 'auth.max-failed-logins' }) }));

    expect(field).toHaveValue('5');
    expect(screen.queryByRole('button', { name: t('settings.save', { key: 'auth.max-failed-logins' }) })).toBeNull();
  });

  it('bool: unchecking saves "false"', async () => {
    vi.mocked(api.get).mockResolvedValue({
      data: { groups: [{ category: 'matching', items: [{ ...BOOL_ITEM, value: 'true' }] }], total: 1 },
    });
    vi.mocked(api.patch).mockResolvedValue({ data: { ...BOOL_ITEM, value: 'false' } });
    renderWithProviders(<SettingsPage />);
    await matchingPanel();

    await userEvent.click(toggle(BOOL_ITEM.key));

    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.patch).mock.calls[0][1]).toEqual({ value: 'false' });
    expect(toggle(BOOL_ITEM.key)).not.toBeChecked();
  });
});
