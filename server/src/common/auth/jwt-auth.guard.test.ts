import 'reflect-metadata';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { expect, it, vi } from 'vitest';
import { JwtAuthGuard } from './jwt-auth.guard';

it('lets non-HTTP transports through without reading a bearer token', async () => {
  const switchToHttp = vi.fn();
  const context = { getType: () => 'ws', switchToHttp } as unknown as ExecutionContext;

  await expect(new JwtAuthGuard(new Reflector()).canActivate(context)).resolves.toBe(true);
  expect(switchToHttp).not.toHaveBeenCalled();
});
