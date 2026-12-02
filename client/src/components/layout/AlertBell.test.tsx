import { screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { alertsApi } from '@/features/alerts/alerts.api';
import { renderWithProviders, signIn, signOut } from '@/test/renderPage';
import { AlertBell } from './AlertBell';

vi.mock('@/features/alerts/alerts.api', () => ({
  alertsApi: { list: vi.fn(), counts: vi.fn(), acknowledge: vi.fn(), resolve: vi.fn() },
}));

function renderBell() {
  return renderWithProviders(
    <MemoryRouter>
      <AlertBell />
    </MemoryRouter>,
  );
}

describe('AlertBell', () => {
  beforeEach(() => {
    signIn(['alerts:view']);
    vi.mocked(alertsApi.counts).mockResolvedValue({ new: 3, acknowledged: 0 });
  });

  afterEach(() => {
    signOut();
    vi.clearAllMocks();
  });

  it('is hidden without alerts:view', () => {
    signIn(['dashboard:view']);
    renderBell();

    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(alertsApi.counts).not.toHaveBeenCalled();
  });

  it('shows the new count in the badge and the label', async () => {
    renderBell();

    const bell = await screen.findByRole('link', { name: 'แจ้งเตือน มี 3 รายการใหม่' });
    expect(bell).toHaveTextContent('3');
  });

  it('caps the badge at 99+', async () => {
    vi.mocked(alertsApi.counts).mockResolvedValue({ new: 120, acknowledged: 0 });
    renderBell();

    const bell = await screen.findByRole('link', { name: 'แจ้งเตือน มี 120 รายการใหม่' });
    expect(bell).toHaveTextContent('99+');
  });

  it('has no badge at zero', async () => {
    vi.mocked(alertsApi.counts).mockResolvedValue({ new: 0, acknowledged: 4 });
    renderBell();

    await vi.waitFor(() => expect(alertsApi.counts).toHaveBeenCalled());
    const bell = await screen.findByRole('link', { name: 'แจ้งเตือน' });
    expect(bell).not.toHaveTextContent(/\d/);
  });

  it('links to the new alerts tab', async () => {
    renderBell();

    expect(await screen.findByRole('link', { name: /แจ้งเตือน/ })).toHaveAttribute(
      'href',
      '/notifications?status=1',
    );
  });
});
