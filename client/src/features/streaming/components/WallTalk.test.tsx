import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '@/i18n/LanguageProvider';
import type { TalkSession } from '@/features/talk/useTalkSession';
import { WallTalk } from './WallTalk';

function renderTalk(overrides: Partial<TalkSession>) {
  const session: TalkSession = {
    start: vi.fn(), stop: vi.fn(), hangUp: vi.fn(), toggleMute: vi.fn(),
    muted: false, state: 'active', micLevel: 0, readLevel: () => 0, notice: null,
    maxSeconds: 60, elapsedSeconds: 32, ...overrides,
  };
  render(<LanguageProvider><WallTalk session={session} blocker={null} onStart={session.start} /></LanguageProvider>);
  return session;
}

describe('live wall microphone', () => {
  it.each([
    ['requesting-mic', 'กำลังขอสิทธิ์ใช้ไมโครโฟน'],
    ['connecting', 'กำลังเชื่อมต่อเสียง'],
    ['ending', 'กำลังจบการสนทนา'],
  ] as const)('reports %s in the tile and allows cancelling until teardown', (state, message) => {
    const talk = renderTalk({ state });
    expect(screen.getByRole('status')).toHaveTextContent(message);
    fireEvent.click(screen.getByRole('button', { name: 'ยกเลิก' }));
    expect(talk.hangUp).toHaveBeenCalledTimes(state === 'ending' ? 0 : 1);
  });

  it('shows elapsed time and offers to unmute the active call', () => {
    const talk = renderTalk({ muted: true });
    const mic = screen.getByRole('button', { name: 'เปิดไมโครโฟน' });
    expect(mic).toHaveTextContent('0:32');
    fireEvent.click(mic);
    expect(talk.toggleMute).toHaveBeenCalledOnce();
  });

  it('supports dismissing a translated microphone error and retrying', () => {
    const talk = renderTalk({ state: 'error', notice: { key: 'talk.mic.notAllowed' } });
    expect(screen.getByRole('alert')).toHaveTextContent('ไม่ได้รับอนุญาตให้ใช้ไมโครโฟน');
    fireEvent.click(screen.getByRole('button', { name: 'ปิด' }));
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'ลองใหม่' }));
    expect(talk.start).toHaveBeenCalledOnce();
  });

  it('shows server feedback while allowing a later call', () => {
    renderTalk({ state: 'idle', notice: { text: 'Camera busy' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Camera busy');
    expect(screen.getByRole('button', { name: 'เริ่มพูดไปที่กล้อง' })).toBeEnabled();
  });

  it('leaves the picture clear after a normal hangup', () => {
    renderTalk({ state: 'ended', notice: { key: 'talk.ended.1000' } });
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
