import 'reflect-metadata';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { expect, it, vi } from 'vitest';
import { RateLimitGuard } from './rate-limit.guard';
import type { RateLimiterService } from './rate-limiter.service';

it('lets non-HTTP transports through without counting a hit', async () => {
  const hit = vi.fn();
  const guard = new RateLimitGuard(new Reflector(), { hit } as unknown as RateLimiterService);
  const context = { getType: () => 'ws' } as unknown as ExecutionContext;

  await expect(guard.canActivate(context)).resolves.toBe(true);
  expect(hit).not.toHaveBeenCalled();
});
