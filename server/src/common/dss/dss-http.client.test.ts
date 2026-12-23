import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { verifyDssBearer } from '../../test/dss-token';
import {
  DssHttpClient,
  parseDssDeviceList,
  parseDssLocation,
  parseDssOnline,
  parseDssReading,
  parseDssStatus,
  parseDssUpdateTime,
} from './dss-http.client';

const REAL_OK = {
  code: 1000,
  desc: 'Success',
  data: {
    deviceCategory: '1',
    deviceCode: '1000067',
    deviceName: 'Bodycam',
    deviceType: '5',
    gpsX: 100.521467,
    gpsY: 13.718384,
    orgCode: null,
    orgName: 'Test Location',
    status: '1',
    updateTime: 1773248077,
  },
};
const MIDDLEWARE_ERROR = { code: 5000, desc: '', data: null };

describe('parseDssLocation / parseDssOnline', () => {
  it('gpsX = longitude, gpsY = latitude; updateTime is unix seconds', () => {
    const location = parseDssLocation(REAL_OK);
    expect(location).toEqual({
      lat: 13.718384,
      lng: 100.521467,
      recordedAt: new Date(1773248077_000),
      speedKph: null,
    });
  });

  it('code 5000 = the middleware failed, so the status is unknown and not offline', () => {
    expect(parseDssReading(MIDDLEWARE_ERROR, '1000067')).toEqual({
      vendorDeviceId: '1000067',
      online: null,
      location: null,
    });
  });

  it('code 1000 reads data.status ("1" online, "0" offline, missing = unknown)', () => {
    expect(parseDssOnline(REAL_OK)).toBe(true);
    expect(parseDssOnline({ ...REAL_OK, data: { ...REAL_OK.data, status: '0' } })).toBe(false);
    expect(parseDssOnline({ ...REAL_OK, data: { ...REAL_OK.data, status: null } })).toBeNull();
  });

  it('any other code is unknown (null) — never guessed as offline', () => {
    for (const code of [4000, 1001, 5001, undefined]) expect(parseDssOnline({ code, data: null })).toBeNull();
    expect(parseDssReading({ code: 4000, desc: 'x', data: REAL_OK.data }, '1').location).toBeNull();
  });

  it('(0,0), out-of-range and non-numeric coordinates give no location (status still read)', () => {
    const zero = { ...REAL_OK, data: { ...REAL_OK.data, gpsX: 0, gpsY: 0 } };
    expect(parseDssReading(zero, '1000067')).toMatchObject({ online: true, location: null });
    for (const bad of [
      { gpsY: 91, gpsX: 100 },
      { gpsY: 13, gpsX: 181 },
      { gpsY: 'abc', gpsX: 100 },
      { gpsY: null, gpsX: 100 },
    ]) {
      expect(parseDssLocation({ ...REAL_OK, data: { ...REAL_OK.data, ...bad } })).toBeNull();
    }
  });

  it('string coordinates still work; a missing updateTime leaves recordedAt null', () => {
    const payload = { ...REAL_OK, data: { ...REAL_OK.data, gpsX: '100.5', gpsY: '13.7', updateTime: null } };
    expect(parseDssLocation(payload)).toMatchObject({ lat: 13.7, lng: 100.5, recordedAt: null });
  });

  it('a malformed body is unknown with no location', () => {
    for (const body of [null, 'oops', [], { code: 1000 }, { code: 1000, data: 'x' }]) {
      expect(parseDssReading(body, '1')).toEqual({ vendorDeviceId: '1', online: null, location: null });
    }
  });
});

describe('parseDssUpdateTime / parseDssStatus', () => {
  it('seconds, milliseconds, and garbage', () => {
    expect(parseDssUpdateTime(1773248077)?.getTime()).toBe(1773248077_000);
    expect(parseDssUpdateTime(1773248077_000)?.getTime()).toBe(1773248077_000);
    for (const bad of [0, -5, 'x', null, undefined, '']) expect(parseDssUpdateTime(bad)).toBeNull();
  });

  it('status "1" / 1 / "0" / missing', () => {
    expect(parseDssStatus('1')).toBe(true);
    expect(parseDssStatus(1)).toBe(true);
    expect(parseDssStatus('0')).toBe(false);
    expect(parseDssStatus(null)).toBeNull();
    expect(parseDssStatus('')).toBeNull();
  });
});

describe('parseDssDeviceList', () => {
  const row = {
    deviceCode: '1000067',
    deviceName: ' BWC-01 ',
    deviceType: '5',
    deviceTypeName: 'MPT',
    deviceModel: 'DH-MPT230',
    serialNo: 'SN1',
    status: 1,
  };

  it('reads the paged shape { totalCount, pageData }', () => {
    expect(parseDssDeviceList({ code: 1000, data: { totalCount: '1', pageData: [row] } })).toEqual({
      devices: [
        {
          vendorDeviceId: '1000067',
          deviceName: 'BWC-01',
          vendorType: 'MPT',
          model: 'DH-MPT230',
          serialNo: 'SN1',
          online: true,
        },
      ],
      complete: true,
    });
  });

  it('reads a plain array (no totalCount ⇒ complete)', () => {
    const parsed = parseDssDeviceList({ code: 1000, data: [{ ...row, status: '0' }] });
    expect(parsed.complete).toBe(true);
    expect(parsed.devices[0].online).toBe(false);
  });

  it('totalCount above the rows sent ⇒ incomplete (a later page exists)', () => {
    expect(parseDssDeviceList({ code: 1000, data: { totalCount: 250, pageData: [row] } }).complete).toBe(false);
  });

  it('drops rows without deviceCode; numeric deviceType alone gives no vendorType', () => {
    const parsed = parseDssDeviceList({
      code: 1000,
      data: [{ deviceName: 'x' }, { deviceCode: ' 77 ', deviceType: '5' }],
    });
    expect(parsed.devices).toEqual([
      { vendorDeviceId: '77', deviceName: null, vendorType: null, model: null, serialNo: null, online: null },
    ]);
  });

  it('one row with numeric text fields is read as text and does not break the other rows', () => {
    const numeric = { deviceCode: 2, deviceName: 12, deviceTypeName: 34, deviceModel: 56, serialNo: 789, status: 1 };
    const parsed = parseDssDeviceList({ code: 1000, data: [row, numeric] });
    expect(parsed.devices.map((device) => device.vendorDeviceId)).toEqual(['1000067', '2']);
    expect(parsed.devices[1]).toEqual({
      vendorDeviceId: '2', deviceName: '12', vendorType: '34', model: '56', serialNo: '789', online: true,
    });
  });

  it.each([[{ a: 1 }], [['x']], [true]])('a text field holding %j is read as missing', (value) => {
    const parsed = parseDssDeviceList({
      code: 1000,
      data: [{ deviceCode: '2', deviceName: value, deviceTypeName: value, deviceType: value, deviceModel: value, serialNo: value }],
    });
    expect(parsed.devices).toEqual([
      { vendorDeviceId: '2', deviceName: null, vendorType: null, model: null, serialNo: null, online: null },
    ]);
  });

  it('drops a row whose deviceCode is not text or a number', () => {
    expect(parseDssDeviceList({ code: 1000, data: [{ deviceCode: { a: 1 } }, row] }).devices).toHaveLength(1);
  });
});

type Recorded = { method: string; url: string; headers: IncomingMessage['headers']; body: string };
const KEY = 'test-key-test-key-test-key-test-key';
const calls: Recorded[] = [];
let handler: (req: IncomingMessage, res: ServerResponse) => void;
let server: Server;
let baseUrl: string;

const readBody = (req: IncomingMessage) =>
  new Promise<string>((resolve) => {
    let data = '';
    req.on('data', (chunk) => (data += chunk));
    req.on('end', () => resolve(data));
  });

const json = (res: ServerResponse, payload: unknown, status = 200) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(typeof payload === 'string' ? payload : JSON.stringify(payload));
};

const client = (timeoutMs = 2000) =>
  new DssHttpClient({ driver: 'dss', baseUrl, apiKey: KEY, timeoutMs, mockDevices: 100 });

beforeAll(async () => {
  server = createServer(async (req, res) => {
    calls.push({ method: req.method ?? '', url: req.url ?? '', headers: req.headers, body: await readBody(req) });
    handler(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  baseUrl = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

afterEach(() => {
  calls.length = 0;
});

describe('DssHttpClient.fetchReading', () => {
  it('POSTs {deviceCode} to /api/v1/location with a fresh Bearer JWT per request', async () => {
    handler = (_req, res) => json(res, REAL_OK);
    const c = client();
    const reading = await c.fetchReading('1000067');
    await c.fetchReading('1000100');

    expect(reading.location?.lat).toBe(13.718384);
    expect(calls.map((x) => [x.method, x.url])).toEqual([
      ['POST', '/api/v1/location'],
      ['POST', '/api/v1/location'],
    ]);
    expect(JSON.parse(calls[0].body)).toEqual({ deviceCode: '1000067' });
    for (const call of calls) await verifyDssBearer(call.headers.authorization, KEY);
  });

  it('HTTP 200 with code 5000 ⇒ unknown, resolves (not a failure)', async () => {
    handler = (_req, res) => json(res, MIDDLEWARE_ERROR);
    await expect(client().fetchReading('1000067')).resolves.toEqual({
      vendorDeviceId: '1000067',
      online: null,
      location: null,
    });
  });

  it('HTTP 200 with a body that is not JSON ⇒ unknown, no location', async () => {
    handler = (_req, res) => json(res, '<html>oops');
    await expect(client().fetchReading('1')).resolves.toEqual({ vendorDeviceId: '1', online: null, location: null });
  });

  it('HTTP 500 / 401 ⇒ throws once, no retry', async () => {
    handler = (_req, res) => json(res, 'boom', 500);
    await expect(client().fetchReading('1')).rejects.toThrow(/DSS replied 500/);
    handler = (_req, res) => json(res, { detail: 'Invalid or expired token' }, 401);
    await expect(client().fetchReading('1')).rejects.toThrow(/DSS replied 401/);
    expect(calls).toHaveLength(2);
  });

  it('a hung vendor is cut by the timeout', async () => {
    handler = () => {};
    await expect(client(150).fetchReading('1')).rejects.toThrow(/did not respond within 150 ms/);
  });

  it('headers sent then the body stalls: the same timeout cuts the body read (review #2)', async () => {
    handler = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.write('{"code":1000,');
    };
    const started = Date.now();
    await expect(client(150).fetchReading('1')).rejects.toThrow(/did not respond within 150 ms/);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe('DssHttpClient.listDevices', () => {
  it('GETs /api/v1/devices with a Bearer JWT and parses the page', async () => {
    handler = (_req, res) =>
      json(res, { code: 1000, data: { totalCount: 1, pageData: [{ deviceCode: 'A1', deviceTypeName: 'MPT' }] } });
    const inventory = await client().listDevices();
    expect(calls[0]).toMatchObject({ method: 'GET', url: '/api/v1/devices' });
    await verifyDssBearer(calls[0].headers.authorization, KEY);
    expect(inventory.devices.map((d) => d.vendorDeviceId)).toEqual(['A1']);
    expect(inventory.complete).toBe(true);
    expect(inventory.fetchedAt).toBeInstanceOf(Date);
  });

  it('a refused list (code ≠ 1000) or a non-JSON body throws — never an empty list', async () => {
    handler = (_req, res) => json(res, { code: 4000, desc: 'denied', data: null });
    await expect(client().listDevices()).rejects.toThrow(/code=4000/);
    handler = (_req, res) => json(res, 'not json');
    await expect(client().listDevices()).rejects.toThrow(/JSON/);
  });
});

describe('DSS inventory edge responses', () => {
  it('reports an incomplete device inventory without discarding the returned devices', async () => {
    handler = (_req, res) => json(res, {
      code: 1000,
      data: { totalCount: 2, pageData: [{ deviceCode: '1', deviceType: 'MPT' }] },
    });
    await expect(client().listDevices()).resolves.toMatchObject({
      complete: false, devices: [{ vendorDeviceId: '1', vendorType: 'MPT' }],
    });
  });

  it.each([
    [null, 'code=n/a'],
    [{ code: 4000 }, 'code=4000)'],
  ])('reports a rejected device list with its vendor code', async (payload, detail) => {
    handler = (_req, res) => json(res, payload);
    await expect(client().listDevices()).rejects.toThrow(detail);
  });

  it('treats a vendor error as unknown status without treating it as camera offline', async () => {
    handler = (_req, res) => json(res, { code: 4000, desc: 'Unavailable' });
    await expect(client().fetchReading('1')).resolves.toEqual({ vendorDeviceId: '1', online: null, location: null });
  });

  it('keeps a successful reading with no status unknown', async () => {
    handler = (_req, res) => json(res, { code: 1000, data: {} });
    await expect(client().fetchReading('1')).resolves.toEqual({ vendorDeviceId: '1', online: null, location: null });
  });

  it('handles null device rows, absent page data and unset device types', () => {
    expect(parseDssDeviceList({ code: 1000, data: { totalCount: 2, pageData: null } })).toEqual({ complete: false, devices: [] });
    const data = [null, { deviceCode: '1' }, { deviceCode: '2', deviceType: null }, { deviceCode: '3', deviceType: ' ' }];
    const parsed = parseDssDeviceList({ code: 1000, data });
    expect(parsed.devices.map((row) => row.vendorType)).toEqual([null, null, null]);
  });

  it('drops timestamps outside the valid Date range', () => {
    expect(parseDssUpdateTime(8.65e15)).toBeNull();
  });
});

it('reads a device list with unusable rows or without a page as far as it goes', () => {
  expect(parseDssDeviceList({ data: [null, 'text', { deviceCode: '1000027' }] }).devices.map((d) => d.vendorDeviceId)).toEqual(['1000027']);
  expect(parseDssDeviceList({ data: { totalCount: 3 } })).toEqual({ devices: [], complete: false });
  expect(parseDssDeviceList(null)).toEqual({ devices: [], complete: true });
});
