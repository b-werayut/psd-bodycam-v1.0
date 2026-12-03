import { renderHook } from '@testing-library/react';
import { useNavigate } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useAppNavigate } from './useAppNavigate';

vi.mock('react-router-dom', () => ({ useNavigate: vi.fn() }));

describe('useAppNavigate', () => {
  const navigate = vi.fn();

  beforeEach(() => {
    navigate.mockReset();
    vi.mocked(useNavigate).mockReturnValue(navigate);
  });

  it('forwards the target and options to the router', () => {
    const { result } = renderHook(() => useAppNavigate());

    result.current('/login', { replace: true });

    expect(navigate).toHaveBeenCalledWith('/login', { replace: true });
  });

  it('swallows a rejected navigation', async () => {
    const rejection = Promise.reject(new Error('blocked'));
    navigate.mockReturnValue(rejection);
    const { result } = renderHook(() => useAppNavigate());

    expect(() => result.current('/x')).not.toThrow();
    await expect(rejection.catch(() => 'handled')).resolves.toBe('handled');
    await Promise.resolve();
  });

  it('keeps the same function while the router navigate is stable', () => {
    const { result, rerender } = renderHook(() => useAppNavigate());
    const first = result.current;

    rerender();

    expect(result.current).toBe(first);
  });
});
