import { Logger } from '@nestjs/common';
import { dssAuthorizationHeader, dssRequest } from './dss-auth';
import type { DssClient, VendorDevice, VendorDeviceReading, VendorInventory, VendorLocation } from './dss-client';
import type { DssHttpConfig } from './dss-config';
import { isRecord } from '../validation/record';
import { textOf } from '../validation/text';
import { parseJson } from '../validation/json';

export const DSS_SUCCESS_CODE = 1000;

export class DssHttpClient implements DssClient {
  private readonly logger = new Logger(DssHttpClient.name);

  constructor(private readonly config: DssHttpConfig) {}

  async fetchReading(vendorDeviceId: string): Promise<VendorDeviceReading> {
    const body = await this.request('/api/v1/location', {
      method: 'POST',
      body: JSON.stringify({ deviceCode: vendorDeviceId }),
    });
    const payload = parseJson(body);
    const reading = parseDssReading(payload, vendorDeviceId);
    const code = replyCode(payload);
    if (reading.online === null && code !== DSS_SUCCESS_CODE) {
      this.logger.debug(`DSS replied code=${String(code)} for ${vendorDeviceId}, so the status is treated as unknown`);
    }
    return reading;
  }

  async listDevices(): Promise<VendorInventory> {
    const body = await this.request('/api/v1/devices', { method: 'GET' });
    const payload = parseJson(body);
    if (payload === undefined) throw new Error('DSS returned a device list that is not JSON');
    const code = replyCode(payload);
    if (code !== DSS_SUCCESS_CODE) {
      const desc = isRecord(payload) ? textOf(payload.desc) : null;
      throw new Error(`DSS rejected the device list request (code=${String(code)}${desc === null ? '' : `: ${desc}`})`);
    }
    const parsed = parseDssDeviceList(payload);
    if (!parsed.complete) {
      this.logger.warn(
        `DSS reports more devices than the ${parsed.devices.length} it returned, so the list is incomplete and cameras missing from it will not be marked as missing`,
      );
    }
    return { ...parsed, fetchedAt: new Date() };
  }

  private async request(path: string, init: RequestInit): Promise<string> {
    const url = `${this.config.baseUrl}${path}`;
    const res = await dssRequest(
      url,
      {
        ...init,
        headers: {
          'Content-Type': 'application/json;charset=UTF-8',
          Authorization: await dssAuthorizationHeader(this.config.apiKey),
        },
      },
      this.config.timeoutMs,
    );
    if (!res.ok) throw new Error(`DSS replied ${res.status}: ${res.text.slice(0, 200)}`);
    return res.text;
  }
}

function replyCode(payload: unknown): unknown {
  return isRecord(payload) ? payload.code : 'n/a';
}

function locationData(payload: unknown): Record<string, unknown> | null {
  if (!isRecord(payload) || payload.code !== DSS_SUCCESS_CODE) return null;
  return isRecord(payload.data) ? payload.data : null;
}

export function parseDssReading(payload: unknown, vendorDeviceId: string): VendorDeviceReading {
  return { vendorDeviceId, online: parseDssOnline(payload), location: parseDssLocation(payload) };
}

export function parseDssOnline(payload: unknown): boolean | null {
  const data = locationData(payload);
  return data ? parseDssStatus(data.status) : null;
}

export function parseDssLocation(payload: unknown): VendorLocation | null {
  const data = locationData(payload);
  if (!data) return null;
  const lat = toFiniteNumber(data.gpsY);
  const lng = toFiniteNumber(data.gpsX);
  if (lat === null || lng === null) return null;
  if (lat === 0 && lng === 0) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng, recordedAt: parseDssUpdateTime(data.updateTime), speedKph: null };
}

export function parseDssUpdateTime(raw: unknown): Date | null {
  const value = toFiniteNumber(raw);
  if (value === null || value <= 0) return null;
  const date = new Date(value > 1e12 ? value : value * 1000);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function parseDssStatus(raw: unknown): boolean | null {
  const value = toFiniteNumber(raw);
  return value === null ? null : value === 1;
}

export function parseDssDeviceList(payload: unknown): Omit<VendorInventory, 'fetchedAt'> {
  const { rows, total } = deviceRows(isRecord(payload) ? payload.data : null);
  const devices: VendorDevice[] = [];
  for (const row of rows) {
    if (!isRecord(row)) continue;
    const vendorDeviceId = textOf(row.deviceCode);
    if (vendorDeviceId === null) continue;
    devices.push({
      vendorDeviceId,
      deviceName: textOf(row.deviceName),
      vendorType: textOf(row.deviceTypeName) ?? namedDeviceType(row.deviceType),
      model: textOf(row.deviceModel),
      serialNo: textOf(row.serialNo),
      online: parseDssStatus(row.status),
    });
  }
  return { devices, complete: total === null || total <= rows.length };
}

function deviceRows(data: unknown): { rows: unknown[]; total: number | null } {
  if (Array.isArray(data)) return { rows: data, total: null };
  if (!isRecord(data)) return { rows: [], total: null };
  return { rows: Array.isArray(data.pageData) ? data.pageData : [], total: toFiniteNumber(textOf(data.totalCount)) };
}

function namedDeviceType(raw: unknown): string | null {
  const value = textOf(raw);
  return value === null || /^\d+$/.test(value) ? null : value;
}

function toFiniteNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}
