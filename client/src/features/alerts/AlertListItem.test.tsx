import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { LanguageProvider } from '@/i18n/LanguageProvider';
import { AlertListItem } from './AlertListItem';
import type { AlertRow } from './alerts.api';

const alertRow = (over: Partial<AlertRow> = {}): AlertRow => ({
  id: '7',
  alertType: 13,
  severity: 3,
  status: 3,
  title: 'กล้องหาย',
  message: '',
  device: null,
  occurredAt: '2026-12-02T03:42:00.000Z',
  acknowledgedAt: null,
  acknowledgedBy: null,
  resolvedAt: null,
  resolvedBy: null,
  resolvedBySystem: false,
  availableActions: [],
  ...over,
});

function renderItem(alert: AlertRow) {
  render(
    <LanguageProvider>
      <ul>
        <AlertListItem alert={alert} busy={null} onAcknowledge={vi.fn()} onResolve={vi.fn()} />
      </ul>
    </LanguageProvider>,
  );
  return screen.getByRole('listitem');
}

describe('AlertListItem', () => {
  it('omits the camera and message lines when the alert has neither', () => {
    const item = renderItem(alertRow());
    expect(item).not.toHaveTextContent('กล้อง ');
    expect(item.querySelectorAll('p')).toHaveLength(1);
    expect(item).toHaveTextContent(/^.*เกิดเมื่อ /);
  });

  it('falls back to a dash for people the server no longer names', () => {
    const item = renderItem(
      alertRow({
        acknowledgedAt: '2026-12-02T04:00:00.000Z',
        resolvedAt: '2026-12-02T05:00:00.000Z',
      }),
    );
    expect(item).toHaveTextContent(/รับทราบโดย - เมื่อ /);
    expect(item).toHaveTextContent(/ปิดโดย - เมื่อ /);
  });

  it('names the person who resolved the alert', () => {
    const item = renderItem(
      alertRow({ resolvedAt: '2026-12-02T05:00:00.000Z', resolvedBy: { name: 'สมหญิง' } }),
    );
    expect(item).toHaveTextContent(/ปิดโดย สมหญิง เมื่อ /);
  });

  it.each([
    [{ id: '70', code: 'SIM-0007', name: 'SIM-0007' }, 'กล้อง SIM-0007'],
    [{ id: '70', code: null, name: 'Body Cam 7' }, 'กล้อง Body Cam 7'],
    [{ id: '70', code: null, name: null }, 'กล้อง 70'],
  ])('shows a single camera label for %o', (device, label) => {
    renderItem(alertRow({ device }));
    expect(screen.getByText(label)).toBeInTheDocument();
  });
});
