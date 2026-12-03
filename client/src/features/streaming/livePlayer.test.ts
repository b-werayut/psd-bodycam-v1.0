import { describe, expect, it, vi } from 'vitest';

import { canPlayNativeHls, hasMediaSource, playbackErrorText, playbackMode } from './livePlayer';

describe('playbackMode', () => {
  it('prefers hls.js, then native HLS, else none', () => {
    expect(playbackMode({ canPlayNativeHls: true, hlsJsSupported: true })).toBe('hlsjs');
    expect(playbackMode({ canPlayNativeHls: true, hlsJsSupported: false })).toBe('native');
    expect(playbackMode({ canPlayNativeHls: false, hlsJsSupported: false })).toBe('none');
  });
});

describe('hasMediaSource', () => {
  it('accepts any of the MediaSource flavours', () => {
    expect(hasMediaSource({ ManagedMediaSource: {} })).toBe(true);
    expect(hasMediaSource({ MediaSource: {} })).toBe(true);
    expect(hasMediaSource({ WebKitMediaSource: {} })).toBe(true);
    expect(hasMediaSource({})).toBe(false);
  });
});

describe('playbackErrorText', () => {
  it('appends a trimmed detail only when one exists', () => {
    expect(playbackErrorText('failed', '  bad  ')).toBe('failed (bad)');
    expect(playbackErrorText('failed', '   ')).toBe('failed');
    expect(playbackErrorText('failed', null)).toBe('failed');
    expect(playbackErrorText('failed', undefined)).toBe('failed');
  });
});

describe('canPlayNativeHls', () => {
  it('checks both HLS mime types', () => {
    expect(canPlayNativeHls({ canPlayType: vi.fn((type: string) => type === 'application/x-mpegURL' ? 'maybe' : '') as HTMLVideoElement['canPlayType'] })).toBe(true);
    expect(canPlayNativeHls({ canPlayType: vi.fn(() => '') as HTMLVideoElement['canPlayType'] })).toBe(false);
  });
});
