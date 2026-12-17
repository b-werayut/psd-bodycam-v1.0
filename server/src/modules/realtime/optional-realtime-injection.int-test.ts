import type { Type } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootHttpContext, type HttpContext } from '../../test/int-helpers';
import { ActivationRequestPublisher } from '../auth/device-binding/activation-request.publisher';
import { SecurityNotifier } from '../notifications/security-notifier';
import { SetupCodeRequestPublisher } from '../users/setup-code/setup-code-request.publisher';
import { RealtimeGateway } from './realtime.gateway';

let ctx: HttpContext;

beforeAll(async () => {
  ctx = await bootHttpContext();
});

afterAll(async () => {
  await ctx.close();
});

describe('services that take the realtime gateway as optional', () => {
  it.each<[string, Type<unknown>]>([
    ['ActivationRequestPublisher', ActivationRequestPublisher],
    ['SecurityNotifier', SecurityNotifier],
    ['SetupCodeRequestPublisher', SetupCodeRequestPublisher],
  ])('%s receives the app gateway', (_name, service) => {
    expect(Reflect.get(ctx.app.get(service) as object, 'realtime')).toBeInstanceOf(RealtimeGateway);
  });
});
