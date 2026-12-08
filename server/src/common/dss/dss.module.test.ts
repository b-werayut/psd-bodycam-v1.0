import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DSS_CLIENT, type DssClient } from './dss-client';
import { DssHttpClient } from './dss-http.client';
import { DssMockClient } from './dss-mock.client';
import { createDssClient, DssModule } from './dss.module';

@Module({ imports: [DssModule] })
class DssTestModule {}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('createDssClient', () => {
  it('dss driver talks to psd-bwc-dss-services over HTTP', () => {
    const client = createDssClient({
      driver: 'dss',
      baseUrl: 'http://dss.local:3004',
      apiKey: 'k'.repeat(32),
      timeoutMs: 5_000,
      mockDevices: 100,
    });
    expect(client).toBeInstanceOf(DssHttpClient);
  });

  it('mock driver simulates the configured number of cameras', async () => {
    const client = createDssClient({ driver: 'mock', baseUrl: null, apiKey: null, timeoutMs: 5_000, mockDevices: 2 });
    expect(client).toBeInstanceOf(DssMockClient);
    expect((await client.listDevices()).devices.map((d) => d.vendorDeviceId)).toEqual(['SIM-0001', 'SIM-0002']);
  });
});

describe('DssModule', () => {
  it('builds the shared client from the DSS_* env', async () => {
    vi.stubEnv('DSS_DRIVER', 'dss');
    vi.stubEnv('DSS_BASE_URL', 'https://dss.local');
    vi.stubEnv('DSS_API_KEY', 'k'.repeat(32));
    const app = await NestFactory.createApplicationContext(DssTestModule, { logger: false });
    try {
      expect(app.get<DssClient>(DSS_CLIENT)).toBeInstanceOf(DssHttpClient);
    } finally {
      await app.close();
    }
  });
});
