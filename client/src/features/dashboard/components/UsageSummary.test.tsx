import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { LanguageProvider } from '@/i18n/LanguageProvider';
import { th } from '@/i18n/locales/th';
import type { DashboardOverview } from '../dashboard.api';
import { UsageSummary } from './UsageSummary';

const LABELS = ['dashboard.summary.total', 'dashboard.summary.average', 'dashboard.summary.peak', 'dashboard.summary.sessions'] as const;

const renderSummary = (usage: Partial<DashboardOverview['usage']>) => {
  render(
    <LanguageProvider>
      <UsageSummary usage={{ days: [], topCameras: [], ...usage }} />
    </LanguageProvider>,
  );
  return (label: (typeof LABELS)[number]) => screen.getByText(th[label]).nextElementSibling;
};

describe('UsageSummary', () => {
  it('shows a dash for every figure when the server sends no days and no session total', () => {
    const valueOf = renderSummary({});
    for (const label of LABELS) expect(valueOf(label)).toHaveTextContent(/^—$/);
  });

  it('uses the single-session wording for one session', () => {
    const valueOf = renderSummary({
      days: [{ date: '2026-12-01', usageSeconds: 3600, camerasUsed: 1, sessions: 1 }],
      totalSessions: 1,
    });
    expect(valueOf('dashboard.summary.sessions')).toHaveTextContent(th['dashboard.summary.oneSession']);
    expect(valueOf('dashboard.summary.total')).toHaveTextContent('1 ชม.');
  });
});
