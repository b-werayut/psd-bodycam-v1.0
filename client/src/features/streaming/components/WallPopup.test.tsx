import { act, render, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WallMirror, useWallPopup } from './WallPopup';

afterEach(() => { vi.restoreAllMocks(); });

describe('wall mirror', () => {
  it('mirrors one decoded media stream and releases its tracks on return', () => {
    const source = document.createElement('video');
    const track = { stop: vi.fn() };
    const stream = { getVideoTracks: () => [track], getTracks: () => [track] };
    const capture = vi.fn(() => stream);
    Object.assign(source, { captureStream: capture });
    const { container, unmount } = render(<WallMirror source={source} />);
    const video = container.querySelector('video')!;
    expect(video.srcObject).toBe(stream);
    expect(video.muted).toBe(true);
    expect(capture).toHaveBeenCalledOnce();
    unmount();
    expect(track.stop).toHaveBeenCalledOnce();
    expect(video.srcObject).toBeNull();
  });

  it('mirrors using canvas when no video track is available, follows resolution changes and cancels painting', () => {
    const source = document.createElement('video');
    const stop = vi.fn();
    Object.assign(source, { mozCaptureStream: () => ({ getVideoTracks: () => [], getTracks: () => [{ stop }] }) });
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
    const raf = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(42);
    const cancel = vi.spyOn(window, 'cancelAnimationFrame');
    const { container, unmount } = render(<WallMirror source={source} />);
    expect(stop).toHaveBeenCalledOnce();
    expect(drawImage).not.toHaveBeenCalled();
    const canvas = container.querySelector('canvas')!;
    Object.defineProperties(source, { readyState: { value: 3 }, videoWidth: { value: 640 }, videoHeight: { value: 360 } });
    raf.mock.calls[0][0](0);
    raf.mock.calls[1][0](20);
    expect(drawImage).toHaveBeenCalledWith(source, 0, 0);
    expect(canvas.width).toBe(640);
    expect(canvas.height).toBe(360);
    unmount();
    expect(cancel).toHaveBeenCalledWith(42);
  });

  it('falls back when native media capture fails', () => {
    const source = document.createElement('video');
    Object.assign(source, { captureStream: () => { throw new Error('unsupported'); } });
    const { container } = render(<WallMirror source={source} />);
    expect(container.querySelector('canvas')).toBeVisible();
  });

  it('does not start rendering in a detached document', () => {
    const source = document.createElement('video');
    const container = document.implementation.createHTMLDocument().body.appendChild(document.createElement('div'));
    render(<WallMirror source={source} />, { container });
    expect(container.querySelector('canvas')?.hidden).toBe(true);
  });
});

describe('wall pop-up lifetime', () => {
  it('copies compiled styles into the new document and preserves links with restricted CSS rules', () => {
    const child = Object.assign(new EventTarget(), { document: document.implementation.createHTMLDocument(), close: vi.fn() });
    vi.spyOn(window, 'open').mockReturnValue(child as unknown as Window);
    const local = document.createElement('link');
    local.rel = 'stylesheet';
    const external = local.cloneNode() as HTMLLinkElement;
    Object.defineProperty(local, 'sheet', { value: { cssRules: [{ cssText: '.wall-tools { position: absolute; }' }] } });
    Object.defineProperty(external, 'sheet', { value: { get cssRules() { throw new DOMException('SecurityError'); } } });
    document.head.append(local, external);
    try {
      const { result } = renderHook(() => useWallPopup(true, 'Camera'));
      act(() => result.current.open());
      expect(child.document.head.textContent).toContain('.wall-tools { position: absolute; }');
      expect(child.document.querySelectorAll('link[rel="stylesheet"]')).toHaveLength(1);
    } finally {
      local.remove();
      external.remove();
    }
  });

  it('closes the separate window when the live session is lost', () => {
    const child = Object.assign(new EventTarget(), { document: document.implementation.createHTMLDocument(), close: vi.fn() });
    vi.spyOn(window, 'open').mockReturnValue(child as unknown as Window);
    const { result, rerender } = renderHook((live) => useWallPopup(live, 'Camera'), { initialProps: true });
    act(() => result.current.open());
    expect(child.document.title).toBe('Camera');
    rerender(false);
    expect(child.close).toHaveBeenCalledOnce();
    expect(result.current.popup).toBeNull();
  });
});
