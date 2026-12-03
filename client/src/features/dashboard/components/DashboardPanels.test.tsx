import { render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LanguageProvider } from '@/i18n/LanguageProvider';
import { ActiveSessionsPanel } from './ActiveSessionsPanel';
import { TopCamerasPanel } from './TopCamerasPanel';

afterEach(() => {
  vi.useRealTimers();
});

describe('ActiveSessionsPanel', () => {
  it('shows minutes for a session running under an hour', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-02T10:00:00.000Z'));
    render(
      <LanguageProvider>
        <ActiveSessionsPanel
          sessions={[
            {
              sessionId: '1',
              deviceId: '10',
              deviceCode: 'BWC-01',
              deviceName: null,
              platformState: 'online',
              startedAt: '2026-12-02T09:35:00.000Z',
              idleOrCharging: false,
            },
          ]}
        />
      </LanguageProvider>,
    );
    const item = within(screen.getByRole('list', { name: 'กำลังใช้งานตอนนี้' })).getByRole('listitem');
    expect(item).toHaveTextContent('BWC-01');
    expect(item).not.toHaveTextContent('·');
    expect(item).toHaveTextContent('25 นาที');
  });
});

describe('TopCamerasPanel', () => {
  it('uses the code alone without a name and the single-session wording', () => {
    render(
      <LanguageProvider>
        <TopCamerasPanel
          cameras={[{ deviceId: '10', deviceCode: 'BWC-01', deviceName: '  ', usageSeconds: 5400, sessions: 1 }]}
        />
      </LanguageProvider>,
    );
    const item = screen.getByRole('listitem');
    expect(item).toHaveTextContent(/^BWC-011\.5 ชม\. · 1 ครั้ง$/);
  });
});
