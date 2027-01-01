import { render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LanguageProvider } from '@/i18n/LanguageProvider';
import { ActiveSessionsPanel } from './ActiveSessionsPanel';
import { TopCamerasPanel } from './TopCamerasPanel';

afterEach(() => {
  vi.useRealTimers();
});

describe('ActiveSessionsPanel', () => {
  it('shows the full active count and keeps all 30 cameras available, then updates to empty', () => {
    const sessions = Array.from({ length: 30 }, (_, index) => ({
      sessionId: String(index + 1),
      deviceId: String(index + 1),
      deviceCode: `BWC-${String(index + 1).padStart(2, '0')}`,
      deviceName: null,
      platformState: 'online' as const,
      startedAt: '2026-12-02T09:35:00.000Z',
    }));
    const { rerender } = render(
      <LanguageProvider><ActiveSessionsPanel sessions={sessions} /></LanguageProvider>,
    );

    expect(screen.getByRole('heading', { name: 'กำลังใช้งานตอนนี้ (30)' })).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'กำลังใช้งานตอนนี้' });
    expect(list).toHaveAttribute('tabindex', '0');
    expect(within(list).getAllByRole('listitem')).toHaveLength(30);
    expect(within(list).getByText('BWC-30')).toBeInTheDocument();

    rerender(<LanguageProvider><ActiveSessionsPanel sessions={[]} /></LanguageProvider>);
    expect(screen.getByRole('heading', { name: 'กำลังใช้งานตอนนี้ (0)' })).toBeInTheDocument();
    expect(screen.getByText('ยังไม่มีกล้องที่กำลังใช้งาน')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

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

describe('camera names on the dashboard', () => {
  const deviceName = 'กล้องประจำทีมตรวจพื้นที่และรักษาความปลอดภัยอาคารสำนักงานใหญ่ ฝั่งทิศตะวันออก';
  const panels = {
    'in use now': <ActiveSessionsPanel sessions={[{ sessionId: '1', deviceId: '10', deviceCode: '1000029', deviceName, platformState: 'online', startedAt: '2026-12-02T09:35:00.000Z' }]} />,
    'used the most': <TopCamerasPanel cameras={[{ deviceId: '10', deviceCode: '1000029', deviceName, usageSeconds: 5400, sessions: 1 }]} />,
  };

  it.each(Object.entries(panels))('puts the whole code beside the name where a camera is %s', (_, panel) => {
    render(<LanguageProvider>{panel}</LanguageProvider>);

    const name = screen.getByTitle(deviceName);
    const code = screen.getByText('1000029');
    expect(name).toHaveTextContent(deviceName);
    expect(name).toHaveClass('line-clamp-2', 'min-w-0');
    expect(code).toHaveClass('shrink-0');
    expect(name.parentElement).toBe(code.parentElement);
    expect(name.parentElement).toHaveClass('flex', 'flex-wrap', 'xl:flex-nowrap');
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
    expect(item).toHaveTextContent(/^BWC-011 ชม\. 30 นาที · 1 ครั้ง$/);
  });
});
