import { cleanup, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { th } from '@/i18n/locales/th';
import { renderWithProviders, signIn, signOut } from '@/test/renderPage';
import { HomeRoute } from './HomeRoute';

vi.mock('@/features/dashboard/DashboardPage', () => ({
  DashboardPage: () => <div data-testid="dashboard-page" />,
}));

afterEach(() => {
  cleanup();
  signOut();
});

const renderHome = () =>
  renderWithProviders(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={<HomeRoute />} />
        <Route path="/work-orders" element={<div data-testid="work-orders-page" />} />
      </Routes>
    </MemoryRouter>,
  );

describe('home route', () => {
  it('shows the dashboard to a user with dashboard:view', () => {
    signIn(['dashboard:view', 'work-orders:read']);
    renderHome();

    expect(screen.getByTestId('dashboard-page')).toBeInTheDocument();
  });

  it('shows the dashboard to the administrator', () => {
    signIn([], { roleCode: 'SUPER_ADMIN' });
    renderHome();

    expect(screen.getByTestId('dashboard-page')).toBeInTheDocument();
  });

  it('redirects a user without dashboard:view to the first menu they can open', () => {
    signIn(['work-orders:read']);
    renderHome();

    expect(screen.queryByTestId('dashboard-page')).not.toBeInTheDocument();
    expect(screen.getByTestId('work-orders-page')).toBeInTheDocument();
  });

  it('shows the permission notice when the user can open no menu at all', () => {
    signIn([]);
    renderHome();

    expect(screen.queryByTestId('dashboard-page')).not.toBeInTheDocument();
    expect(screen.queryByTestId('work-orders-page')).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(th['permission.deniedTitle']);
    expect(screen.getByRole('alert')).toHaveTextContent('dashboard:view');
  });
});

