import { setTimeout as delay } from 'node:timers/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fetchEntraUsers,
  GRAPH_SELECT_FIELDS,
  keepAllowedDomains,
  parseGraphUser,
  readGraphConfig,
  usersFilter,
} from './graph-users.client';
import type { EntraUser } from './entra-user-sync.plan';

vi.mock('node:timers/promises', async (importOriginal) => ({
  ...await importOriginal<typeof import('node:timers/promises')>(),
  setTimeout: vi.fn().mockResolvedValue(undefined),
}));

const user = (upn: string): EntraUser => ({
  id: 'x',
  userPrincipalName: upn,
  displayName: null,
  mail: null,
  mobilePhone: null,
  accountEnabled: true,
  userType: 'Member',
});

const BASE = {
  AZURE_AD_TENANT_ID: '11111111-2222-3333-4444-555555555555',
  GRAPH_CLIENT_ID: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
  GRAPH_CLIENT_SECRET: 'secret',
};

describe('usersFilter', () => {
  it('ค่าเริ่มต้น = เอาเฉพาะ Member ที่เปิดใช้งาน และไม่ต้องใช้ advanced query', () => {
    expect(usersFilter(false)).toEqual({
      filter: "accountEnabled eq true and userType eq 'Member'",
      advanced: false,
    });
  });

  it('GRAPH_INCLUDE_ALL = ไม่ส่ง $filter (ไว้ไล่ปัญหา)', () => {
    expect(usersFilter(true)).toEqual({ filter: null, advanced: false });
  });

  it('ตั้งโดเมน = กรองที่ Graph ด้วย endsWith และบังคับ advanced query', () => {
    expect(usersFilter(false, ['psd.co.th'])).toEqual({
      filter:
        "accountEnabled eq true and userType eq 'Member' and (endsWith(userPrincipalName,'@psd.co.th'))",
      advanced: true,
    });
  });

  it('หลายโดเมนต่อด้วย or และครอบวงเล็บ', () => {
    const { filter } = usersFilter(false, ['psd.co.th', 'psdroadsolutions.com']);

    expect(filter).toBe(
      "accountEnabled eq true and userType eq 'Member' and " +
        "(endsWith(userPrincipalName,'@psd.co.th') or endsWith(userPrincipalName,'@psdroadsolutions.com'))",
    );
  });

  it('GRAPH_DOMAIN_FIELD=mail = เทียบด้วย mail', () => {
    const { filter } = usersFilter(false, ['psd.co.th'], 'mail');

    expect(filter).toContain("endsWith(mail,'@psd.co.th')");
  });

  it('includeAll ชนะ แม้ตั้งโดเมนไว้', () => {
    expect(usersFilter(true, ['psd.co.th'])).toEqual({ filter: null, advanced: false });
  });

  it("escape เครื่องหมาย ' ในค่าโดเมน", () => {
    const { filter } = usersFilter(false, ["ev'il.com"]);

    expect(filter).toContain("endsWith(userPrincipalName,'@ev''il.com')");
  });
});

describe('keepAllowedDomains', () => {
  it('ไม่ตั้งโดเมน = ไม่กรอง', () => {
    const users = [user('a@psd.co.th'), user('b@other.com')];
    expect(keepAllowedDomains(users, [])).toHaveLength(2);
  });

  it('กรองตามโดเมน แบบไม่แยกตัวพิมพ์', () => {
    const users = [user('a@PSD.co.th'), user('b@psdroadsolutions.com'), user('c@outlook.com')];
    const kept = keepAllowedDomains(users, ['psd.co.th', 'psdroadsolutions.com']);
    expect(kept.map((u) => u.userPrincipalName)).toEqual(['a@PSD.co.th', 'b@psdroadsolutions.com']);
  });

  it('โดเมนที่ลงท้ายคล้ายกันต้องไม่หลุดเข้ามา', () => {
    const kept = keepAllowedDomains([user('x@notpsd.co.th')], ['psd.co.th']);
    expect(kept).toHaveLength(0);
  });

  it('UPN ไม่มี @ = ตัดออก', () => {
    expect(keepAllowedDomains([user('broken')], ['psd.co.th'])).toHaveLength(0);
  });
});

describe('parseGraphUser', () => {
  it('ไม่มี id หรือ UPN = ข้ามแถว (บัญชีห้องประชุม/ทรัพยากร)', () => {
    expect(parseGraphUser(null)).toBeNull();
    expect(parseGraphUser({ displayName: 'ห้องประชุม' })).toBeNull();
    expect(parseGraphUser({ id: 'x', userPrincipalName: '' })).toBeNull();
  });

  it('อ่านฟิลด์เสริมครบ และ businessPhones เป็น array', () => {
    const parsed = parseGraphUser({
      id: 'oid-1',
      userPrincipalName: 'somchai@psd.co.th',
      displayName: 'สมชาย',
      givenName: 'สมชาย',
      surname: 'ทดสอบ',
      businessPhones: ['02-111-2222', '', 'ต่อ 101'],
      jobTitle: 'ช่างติดตั้ง',
      department: 'INSTALL',
      companyName: 'PSD',
      officeLocation: 'สำนักงานใหญ่',
      employeeId: 'EMP-001',
      employeeType: 'Employee',
      onPremisesSamAccountName: 'somchai',
      createdDateTime: '2024-01-31T04:05:06Z',
    });

    expect(parsed?.businessPhones).toEqual(['02-111-2222', 'ต่อ 101']);
    expect(parsed?.employeeId).toBe('EMP-001');
    expect(parsed?.onPremisesSamAccountName).toBe('somchai');
    expect(parsed?.createdDateTime).toBe('2024-01-31T04:05:06Z');
  });

  it('ช่องว่างล้วน / ไม่ส่งมา / ชนิดผิด = null', () => {
    const parsed = parseGraphUser({
      id: 'oid-2',
      userPrincipalName: 'b@psd.co.th',
      jobTitle: '   ',
      employeeId: 12345,
      accountEnabled: 'true',
    });

    expect(parsed?.jobTitle).toBeNull();
    expect(parsed?.employeeId).toBeNull();
    expect(parsed?.department).toBeNull();
    expect(parsed?.businessPhones).toEqual([]);
    expect(parsed?.accountEnabled).toBeNull();
  });

  it('ทุกฟิลด์ใน $select มีที่เก็บใน EntraUser', () => {
    const parsed = parseGraphUser({ id: 'oid-3', userPrincipalName: 'c@psd.co.th' });
    for (const field of GRAPH_SELECT_FIELDS) {
      expect(parsed).toHaveProperty(field);
    }
  });
});

describe('readGraphConfig — โดเมนและโหมด', () => {
  it('ถอยไปใช้ AZURE_AD_ALLOWED_EMAIL_DOMAINS เมื่อไม่ตั้ง GRAPH_ALLOWED_DOMAINS', () => {
    const config = readGraphConfig({
      ...BASE,
      AZURE_AD_ALLOWED_EMAIL_DOMAINS: '@PSD.co.th, psdroadsolutions.com',
    });
    expect(config.allowedDomains).toEqual(['psd.co.th', 'psdroadsolutions.com']);
  });

  it('GRAPH_ALLOWED_DOMAINS ทับค่าของ SSO ได้เมื่อต้องการแยกกัน', () => {
    const config = readGraphConfig({
      ...BASE,
      AZURE_AD_ALLOWED_EMAIL_DOMAINS: 'psd.co.th',
      GRAPH_ALLOWED_DOMAINS: 'psdconstruction2011.com',
    });
    expect(config.allowedDomains).toEqual(['psdconstruction2011.com']);
  });

  it('ไม่ตั้งทั้งคู่ = ไม่จำกัดโดเมน และ includeAll ปิดอยู่', () => {
    const config = readGraphConfig(BASE);
    expect(config.allowedDomains).toEqual([]);
    expect(config.includeAll).toBe(false);
  });

  it('GRAPH_DOMAIN_FIELD=mail ไม่สนตัวพิมพ์และช่องว่าง', () => {
    expect(readGraphConfig({ ...BASE, GRAPH_DOMAIN_FIELD: ' Mail ' }).domainField).toBe('mail');
    expect(readGraphConfig({ ...BASE, GRAPH_DOMAIN_FIELD: 'upn' }).domainField).toBe('userPrincipalName');
  });

  it('lists missing tenant, client ID, and secret together', () => {
    expect(() => readGraphConfig({})).toThrow(/GRAPH_TENANT_ID.*GRAPH_CLIENT_ID.*GRAPH_CLIENT_SECRET/);
  });

  it('rejects an invalid tenant GUID', () => {
    expect(() => readGraphConfig({ ...BASE, GRAPH_TENANT_ID: 'not-a-guid' })).toThrow(/GUID/);
  });

  it('requires a separate Graph client ID from the SSO client', () => {
    expect(() => readGraphConfig({ ...BASE, AZURE_AD_CLIENT_ID: BASE.GRAPH_CLIENT_ID })).toThrow(/GRAPH_CLIENT_ID.*AZURE_AD_CLIENT_ID/);
  });
});

describe('fetchEntraUsers', () => {
  const config = readGraphConfig(BASE);
  const loginBaseUrl = 'https://login.example.test';
  const graphBaseUrl = 'https://graph.example.test';

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it.each([
    [undefined, 5_000], ['0', 1_000], ['120', 60_000],
  ])('retries throttling without using a page slot (Retry-After: %s)', async (retryAfter, waitMs) => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json({ access_token: 'fixture-token' }))
      .mockResolvedValueOnce(new Response(null, { status: 429, headers: retryAfter === undefined ? {} : { 'Retry-After': retryAfter } }))
      .mockResolvedValueOnce(Response.json({ value: [{ id: 'member-1', userPrincipalName: 'member@example.test' }] }));
    vi.stubGlobal('fetch', fetch);
    const onPage = vi.fn();

    await expect(fetchEntraUsers(config, { loginBaseUrl, graphBaseUrl, maxPages: 1, onPage })).resolves.toMatchObject({
      fetched: 1, users: [{ id: 'member-1' }],
    });
    expect(delay).toHaveBeenCalledWith(waitMs);
    expect(fetch.mock.calls[1][0]).toBe(fetch.mock.calls[2][0]);
    expect(onPage).toHaveBeenCalledOnce();
    expect(onPage).toHaveBeenCalledWith(1, 1);
  });

  it('reports token endpoint failures before requesting the directory', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(Response.json({ error_description: 'invalid client' }, { status: 401 }));
    vi.stubGlobal('fetch', fetch);

    await expect(fetchEntraUsers(config, { loginBaseUrl, graphBaseUrl })).rejects.toThrow(/\(401\): invalid client/);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('rejects a successful token response that has no access token', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({})));
    await expect(fetchEntraUsers(config, { loginBaseUrl, graphBaseUrl })).rejects.toThrow(/\(200\)/);
  });

  it('rejects a token response that is not a JSON object before requesting the directory', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json(['fixture-token']));
    vi.stubGlobal('fetch', fetch);

    await expect(fetchEntraUsers(config, { loginBaseUrl, graphBaseUrl })).rejects.toThrow(/^Microsoft token request failed \(200\)$/);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('rejects an access token with the wrong type before requesting the directory', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ access_token: 123 }));
    vi.stubGlobal('fetch', fetch);

    await expect(fetchEntraUsers(config, { loginBaseUrl, graphBaseUrl })).rejects.toThrow(/^Microsoft token request failed \(200\)$/);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it.each([{ value: {} }, { value: [], '@odata.nextLink': 42 }, null])('rejects a malformed directory page', async (page) => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(Response.json({ access_token: 'fixture-token' }))
      .mockResolvedValueOnce(Response.json(page)));

    await expect(fetchEntraUsers(config, { loginBaseUrl, graphBaseUrl })).rejects.toThrow(/Graph.*response/i);
  });

  it('preserves the directory status when the error body cannot be read', async () => {
    const unreadable = new ReadableStream({ start(controller) { controller.error(new Error('stream reset')); } });
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(Response.json({ access_token: 'fixture-token' }))
      .mockResolvedValueOnce(new Response(unreadable, { status: 503 })));

    await expect(fetchEntraUsers(config, { loginBaseUrl, graphBaseUrl })).rejects.toThrow(/^Graph users request failed \(503\)$/);
  });

  it('treats a response without a value array as an empty page', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(Response.json({ access_token: 'fixture-token' }))
      .mockResolvedValueOnce(Response.json({})));
    const onPage = vi.fn();

    await expect(fetchEntraUsers(config, { loginBaseUrl, graphBaseUrl, onPage })).resolves.toMatchObject({ users: [], fetched: 0 });
    expect(onPage).toHaveBeenCalledOnce();
    expect(onPage).toHaveBeenCalledWith(0, 0);
  });

  it('filters allowed domains at Graph with an advanced query and keeps every returned user', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json({ access_token: 'fixture-token' }))
      .mockResolvedValueOnce(Response.json({ value: [{ id: 'member-1', userPrincipalName: 'member@other.example' }] }));
    vi.stubGlobal('fetch', fetch);

    const result = await fetchEntraUsers({ ...config, allowedDomains: ['psd.co.th'] }, { loginBaseUrl, graphBaseUrl });

    const [url, init] = fetch.mock.calls[1];
    expect(String(url)).toContain('&$filter=');
    expect(String(url)).toContain('&$count=true');
    expect(init?.headers).toMatchObject({ ConsistencyLevel: 'eventual' });
    expect(result).toMatchObject({ fetched: 1, droppedByDomain: 0, filteredAtGraph: true, domainFilteredAtGraph: true });
  });

  it('GRAPH_INCLUDE_ALL sends no $filter and drops other domains locally', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json({ access_token: 'fixture-token' }))
      .mockResolvedValueOnce(Response.json({ value: [
        { id: 'member-1', userPrincipalName: 'member@psd.co.th' },
        { id: 'guest-1', userPrincipalName: 'guest@other.example' },
      ] }));
    vi.stubGlobal('fetch', fetch);

    const result = await fetchEntraUsers(
      { ...config, includeAll: true, allowedDomains: ['psd.co.th'] },
      { loginBaseUrl, graphBaseUrl },
    );

    const [url, init] = fetch.mock.calls[1];
    expect(String(url)).not.toContain('$filter');
    expect(String(url)).not.toContain('$count');
    expect(init?.headers).not.toHaveProperty('ConsistencyLevel');
    expect(result.users.map((u) => u.id)).toEqual(['member-1']);
    expect(result).toMatchObject({ fetched: 2, droppedByDomain: 1, filteredAtGraph: false, domainFilteredAtGraph: false });
  });
});
