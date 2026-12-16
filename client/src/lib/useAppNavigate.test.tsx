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

    result.current('/users', { replace: true });

    expect(navigate).toHaveBeenCalledWith('/users', { viewTransition: true, replace: true });
  });

  it('keeps navigation back to login outside the authenticated page transition', () => {
    const { result } = renderHook(() => useAppNavigate());
    result.current('/login', { replace: true });
    expect(navigate).toHaveBeenCalledWith('/login', { viewTransition: false, replace: true });
  });

  it('allows callers to explicitly disable a view transition', () => {
    const { result } = renderHook(() => useAppNavigate());
    result.current('/users', { viewTransition: false });
    expect(navigate).toHaveBeenCalledWith('/users', { viewTransition: false });
  });

  it('supports object destinations and query-only targets', () => {
    const { result } = renderHook(() => useAppNavigate());
    result.current({ pathname: '/users', search: '?page=2' });
    expect(navigate).toHaveBeenLastCalledWith({ pathname: '/users', search: '?page=2' }, { viewTransition: true });
    result.current({ search: '?page=3' });
    expect(navigate).toHaveBeenLastCalledWith({ search: '?page=3' }, { viewTransition: true });
    result.current('/login?reason=expired#form');
    expect(navigate).toHaveBeenLastCalledWith('/login?reason=expired#form', { viewTransition: false });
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
