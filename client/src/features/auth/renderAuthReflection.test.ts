import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderAuthReflection } from './renderAuthReflection';

const gpu = vi.hoisted(() => ({
  setPixelRatio: vi.fn(), setSize: vi.fn(), render: vi.fn(), clear: vi.fn(), dispose: vi.fn(),
  geometryDispose: vi.fn(), materialDispose: vi.fn(), add: vi.fn(), material: vi.fn(),
}));
vi.mock('three', () => ({
  WebGLRenderer: class { setPixelRatio = gpu.setPixelRatio; setSize = gpu.setSize; render = gpu.render; clear = gpu.clear; dispose = gpu.dispose; },
  Scene: class { add = gpu.add; }, OrthographicCamera: class {}, Mesh: class {},
  PlaneGeometry: class { dispose = gpu.geometryDispose; },
  ShaderMaterial: class { constructor(options: unknown) { gpu.material(options); } dispose = gpu.materialDispose; },
}));

describe('auth reflection renderer', () => {
  let frames: Map<number, FrameRequestCallback>;
  let nextFrame: number;
  beforeEach(() => {
    vi.clearAllMocks(); frames = new Map(); nextFrame = 0;
    vi.stubGlobal('requestAnimationFrame', vi.fn((callback: FrameRequestCallback) => { frames.set(++nextFrame, callback); return nextFrame; }));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it('gracefully skips the optional reflection without WebGL', () => {
    expect(renderAuthReflection(document.createElement('canvas'), 1, 0, 1000)).toBeUndefined();
    expect(requestAnimationFrame).not.toHaveBeenCalled();
  });

  it.each([1, 2])('renders at pixel ratio %s, completes and releases resources only once', (ratio) => {
    vi.stubGlobal('devicePixelRatio', ratio);
    const canvas = document.createElement('canvas');
    const loseContext = vi.fn();
    const getExtension = vi.fn(() => ({ loseContext }));
    vi.spyOn(canvas, 'getContext').mockReturnValue({ getExtension } as never);
    const reflection = renderAuthReflection(canvas, -1, 100, 1000)!;
    expect(gpu.setPixelRatio).toHaveBeenCalledWith(Math.min(ratio, 1.5));
    frames.get(1)!(600);
    expect(gpu.render).toHaveBeenCalledTimes(1);
    const options = gpu.material.mock.calls[0][0] as { uniforms: { progress: { value: number }; direction: { value: number } } };
    expect(options.uniforms.progress.value).toBe(0.5);
    expect(options.uniforms.direction.value).toBe(-1);
    frames.get(2)!(1200);
    expect(options.uniforms.progress.value).toBe(1);
    expect(requestAnimationFrame).toHaveBeenCalledTimes(2);
    reflection.dispose(); reflection.release();
    expect(gpu.geometryDispose).toHaveBeenCalledTimes(1);
    expect(gpu.materialDispose).toHaveBeenCalledTimes(1);
    expect(gpu.clear).toHaveBeenCalledTimes(1);
    expect(gpu.dispose).toHaveBeenCalledTimes(1);
    expect(loseContext).toHaveBeenCalledOnce();
  });

  it('cancels an unfinished frame and tolerates a missing context-loss extension', () => {
    vi.stubGlobal('devicePixelRatio', 0);
    const canvas = document.createElement('canvas');
    vi.spyOn(canvas, 'getContext').mockReturnValue({ getExtension: () => null } as never);
    const reflection = renderAuthReflection(canvas, 1, 0, 1000)!;
    reflection.release();
    expect(cancelAnimationFrame).toHaveBeenCalledWith(1);
    expect(gpu.setPixelRatio).toHaveBeenCalledWith(1);
    expect(gpu.render).not.toHaveBeenCalled();
  });
});
