import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FcmPushProvider } from './fcm.push.provider';
import { MockPushProvider } from './mock.push.provider';
import { PUSH_PROVIDER, type PushProvider } from './push-provider.interface';
import { PushModule, pushDriver } from './push.module';

@Module({ imports: [PushModule] })
class PushTestModule {}

async function providedPushProvider(): Promise<PushProvider> {
  const app = await NestFactory.createApplicationContext(PushTestModule, { logger: false });
  try {
    return app.get<PushProvider>(PUSH_PROVIDER);
  } finally {
    await app.close();
  }
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('pushDriver', () => {
  it('selects fcm only when PUSH_PROVIDER_DRIVER says so, ignoring case and spaces', () => {
    expect(pushDriver({ PUSH_PROVIDER_DRIVER: ' FCM ' })).toBe('fcm');
    expect(pushDriver({ PUSH_PROVIDER_DRIVER: 'apns' })).toBe('mock');
    expect(pushDriver({})).toBe('mock');
  });
});

describe('PushModule', () => {
  it('provides the FCM sender when PUSH_PROVIDER_DRIVER=fcm without reading credentials yet', async () => {
    vi.stubEnv('PUSH_PROVIDER_DRIVER', 'fcm');
    vi.stubEnv('FCM_SERVICE_ACCOUNT_FILE', undefined);
    vi.stubEnv('FCM_SERVICE_ACCOUNT_JSON', undefined);
    vi.stubEnv('FCM_PROJECT_ID', undefined);
    expect(await providedPushProvider()).toBeInstanceOf(FcmPushProvider);
  });

  it('provides the logging mock sender by default', async () => {
    vi.stubEnv('PUSH_PROVIDER_DRIVER', undefined);
    expect(await providedPushProvider()).toBeInstanceOf(MockPushProvider);
  });
});
