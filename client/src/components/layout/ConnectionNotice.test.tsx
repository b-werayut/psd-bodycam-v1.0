import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LanguageProvider } from '@/i18n/LanguageProvider';
import { ConnectionNotice } from './ConnectionNotice';

const realtime = vi.hoisted(() => ({ connected: true }));
vi.mock('@/providers/RealtimeProvider', () => ({
  useRealtime: () => ({ connected: realtime.connected, subscribe: () => () => undefined }),
}));

const LOST = /ขาดการเชื่อมต่อกับระบบ/;
const OFFLINE = /เครื่องนี้ไม่ได้เชื่อมต่ออินเทอร์เน็ต/;

function show() {
  const view = render(<ConnectionNotice />, { wrapper: LanguageProvider });
  return (connected: boolean) => {
    realtime.connected = connected;
    view.rerender(<ConnectionNotice />);
  };
}

const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

function setNetwork(online: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
  act(() => window.dispatchEvent(new Event(online ? 'online' : 'offline')));
}

describe('ConnectionNotice', () => {
  beforeEach(() => {
    realtime.connected = true;
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('keeps an empty live region while everything is connected', () => {
    show();
    wait(60_000);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('stays quiet through a short reconnect', () => {
    const setConnected = show();
    setConnected(false);
    wait(9_999);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    setConnected(true);
    wait(60_000);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('says that the page may be out of date when the connection stays lost, until it returns', () => {
    const setConnected = show();
    setConnected(false);
    wait(10_000);
    expect(screen.getByRole('status')).toHaveTextContent(LOST);
    setConnected(true);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    setConnected(false);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('reports a device without a network at once', () => {
    show();
    setNetwork(false);
    expect(screen.getByRole('status')).toHaveTextContent(OFFLINE);
    setNetwork(true);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('names the network first when both are gone', () => {
    const setConnected = show();
    setConnected(false);
    wait(10_000);
    setNetwork(false);
    expect(screen.getByRole('status')).toHaveTextContent(OFFLINE);
    expect(screen.getByRole('status')).not.toHaveTextContent(LOST);
  });
});
