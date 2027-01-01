// Run against a local Vite server. API fixtures are isolated to this browser session.
// PLAYWRIGHT_MODULE_PATH can point to an existing Playwright installation.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const base = process.env.LAYOUT_QA_URL || 'http://127.0.0.1:5190';
const output = process.env.LAYOUT_QA_OUTPUT || path.join(os.tmpdir(), 'bodycam-layout-qa');
const compact = process.argv.includes('--compact');
const selectedPages = process.env.LAYOUT_QA_PAGES?.split(',');
const widths = process.env.LAYOUT_QA_WIDTHS?.split(',').map(Number) || [1440, 1366, 1280, 1024, 768, 390, 375, 320];
const at = '2026-12-07T02:00:00.000Z';
const until = '2026-12-07T05:00:00.000Z';
const paged = data => ({ data, total: data.length, page: 1, pageSize: 100 });
const devices = Array.from({ length: 8 }, (_, index) => ({
  id: String(index + 1), deviceCode: String(1000027 + index),
  name: index === 2 ? 'กล้องประจำทีมตรวจพื้นที่และรักษาความปลอดภัยอาคารสำนักงานใหญ่' : `กล้อง ${index + 1}`,
  platformState: ['online', 'offline', 'unknown'][index % 3], status: 1,
  streamingEnabled: true, platformStatusFetchedAt: at,
}));
const cameras = devices.slice(0, 2).map(device => ({ deviceRef: device.deviceCode, deviceId: device.id,
  deviceCode: device.deviceCode, name: device.name, platformState: device.platformState,
  platformStatusFetchedAt: at, fromSession: false }));
const workOrders = Array.from({ length: 24 }, (_, index) => ({
  id: String(index + 1), workOrderNo: `WO-2026-${String(index + 1).padStart(4, '0')}`,
  title: index === 2 ? 'ตรวจความเรียบร้อยและรักษาความปลอดภัยพื้นที่อาคารสำนักงานใหญ่ประจำวัน' : `ตรวจพื้นที่อาคาร ${index + 1}`,
  status: [2, 1, 3][index % 3], needsReview: false,
  team: { id: '1', code: 'SEC-01', name: 'ทีมรักษาความปลอดภัย' }, leader: { id: '1', name: 'สมชาย ใจดี' },
  booking: { id: String(index + 1), externalJobNo: `BK-2026-${index + 1}`, doNo: 'DO-001', shNo: 'SH-001',
    plannedStartAt: at, plannedEndAt: until, siteName: 'สำนักงานใหญ่', detail: false },
  workWindow: { from: at, to: until }, openedAt: at, closedAt: index % 3 === 2 ? until : null,
  lastActivityAt: at, cameras, rowVersion: 1,
}));
const fullBooking = { ...workOrders[0].booking, siteName: undefined, detail: true, sourceSystem: 'smart-booking', externalJobId: 'JOB-1',
  status: 2, rawStatus: null, scheduledDate: null, checkInAt: at, checkOutAt: null, deviceRefs: [], lastSyncedAt: at,
  site: { name: 'สำนักงานใหญ่', address: '1828 ถนนพระราม 4 แขวงคลองเตย เขตคลองเตย กรุงเทพมหานคร 10110', lat: 13.7189, lng: 100.5607 } };
const user = { id: '1', username: 'admin1', firstName: 'ผู้ดูแล', lastName: 'ระบบ', email: 'admin@example.test',
  roleCode: 'SUPER_ADMIN', roleName: 'ผู้ดูแลระบบ', permissions: [] };
const users = Array.from({ length: 24 }, (_, index) => ({ ...user, id: String(index + 1), username: `operator${index + 1}`,
  firstName: 'สมชาย', lastName: `เจ้าหน้าที่ ${index + 1}`, roleId: '1', roleCode: 'OPERATOR', roleName: 'เจ้าหน้าที่',
  email: `operator${index + 1}@example.test`, phone: '0812345678', status: 1, lastLoginAt: at,
  azureLinked: index % 2 === 0, bookingEmployeeRef: null, availableActions: ['edit', 'suspend'] }));
const entra = { dryRun: true, entraTotal: 2, entraFetched: 2, entraDroppedByDomain: 0, filteredAtGraph: true,
  allowedDomains: ['example.test'], domainFilteredAtGraph: true, domainField: 'userPrincipalName', applied: 0,
  unchanged: 0, updates: [], notInEntra: [], conflicts: [],
  missingInSystem: [{ upn: 'operator@example.test', displayName: 'เจ้าหน้าที่ทดสอบ', oid: 'entra-1' }],
  entraUsers: [{ id: 'entra-1', userPrincipalName: 'operator@example.test', displayName: 'เจ้าหน้าที่ทดสอบ',
    mail: 'operator@example.test', mobilePhone: '0812345678', accountEnabled: true, userType: 'Member' }],
  entraFields: ['displayName', 'mail', 'mobilePhone'] };
const routes = [
  ['dashboard', '/'], ['live-wall', '/live-wall'], ['work-orders', '/work-orders'],
  ['work-order-detail', '/work-orders/1'], ['tracking', '/tracking'],
  ['history', '/tracking/history?deviceId=1'], ['evidence', `/evidence?deviceId=1&date=${new Date(Date.now() - 86400000).toISOString().slice(0, 10)}`],
  ['users', '/users'], ['entra-users', '/entra-users'], ['devices', '/devices'],
  ['camera-guide', '/camera-guide'], ['notifications', '/notifications'],
  ['audit-logs', '/audit-logs'], ['settings', '/settings'], ['login', '/login'],
];
const scrollsInsideFrom = { 'work-orders': 1280, users: 1440, 'audit-logs': 1366 };

function response(url) {
  const endpoint = url.pathname.replace(/^\/api(?:\/v1)?/, '');
  if (endpoint === '/auth/refresh') return { accessToken: 'layout-qa', user };
  if (endpoint === '/auth/config') return { sso: { enabled: false }, passwordLogin: { enabled: true } };
  if (endpoint === '/devices') return paged(devices.map((device, index) => ({
    ...device, vendorDeviceId: device.deviceCode, model: 'Bodycam', serialNo: `BWC-000${index + 1}`,
    vendorSeenAt: at, vendorMissingSince: index === 5 ? at : null, lastFixAt: index % 2 ? null : at,
  })));
  if (endpoint === '/devices/sync') return {
    vendorTotal: devices.length - 1, complete: true, created: 0, updated: 0, missing: 0,
    reappeared: 0, skipped: 0, createdCodes: [], missingCodes: [], reappearedCodes: [], skippedItems: [],
  };
  if (endpoint === '/camera-guide/session') return null;
  if (endpoint === '/streams/sessions') return { data: [], limit: 9 };
  if (endpoint === '/streams/recordings') {
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');
    return { data: Array.from({ length: 3 }, (_, index) => ({
      startAt: new Date(Date.parse(from) + index * 1800000).toISOString(),
      endAt: new Date(Date.parse(from) + index * 1800000 + 900000).toISOString(),
      durationSeconds: 900, workOrder: null,
    })), from, to };
  }
  if (endpoint === '/evidence-exports/policy') return { maxMinutes: 60 };
  if (endpoint === '/tracking/positions') return { data: devices.map((device, index) => ({
    deviceId: device.id, deviceCode: device.deviceCode, name: device.name, lat: 13.75 + index / 1000,
    lng: 100.5 + index / 1000, speedKph: 0, heading: 0, lastFixAt: new Date().toISOString(), fixValid: true,
    platformState: device.platformState, platformStatusFetchedAt: at,
  })), total: devices.length, fixActiveSeconds: 300 };
  if (endpoint === '/work-orders') return paged(workOrders.filter(row =>
    (!url.searchParams.get('status') || String(row.status) === url.searchParams.get('status')) &&
    (!url.searchParams.get('q') || `${row.workOrderNo} ${row.title}`.includes(url.searchParams.get('q')))));
  if (/^\/work-orders\/\d+\/events$/.test(endpoint)) return { data: [] };
  if (/^\/work-orders\/\d+\/cameras$/.test(endpoint)) return { data: cameras };
  if (/^\/work-orders\/\d+$/.test(endpoint)) return { ...workOrders[0], booking: fullBooking, closeReason: null, reviewReasons: [], note: null, availableActions: [] };
  if (endpoint === '/users') return paged(users);
  if (endpoint === '/users/activation-requests') return { data: [], awaitingCode: [] };
  if (endpoint === '/users/setup-code-requests') return [];
  if (endpoint === '/roles') return { data: [{ id: '1', code: 'OPERATOR', name: 'เจ้าหน้าที่', isSystem: true }], total: 1, reservedPermissions: [] };
  if (/^\/roles\/\d+\/permissions$/.test(endpoint)) return { data: [], total: 0 };
  if (endpoint === '/users/entra-directory') return entra;
  if (endpoint === '/alerts/counts') return { new: 6, acknowledged: 2 };
  if (endpoint === '/alerts') return paged(devices.slice(0, 6).map((device, index) => ({ id: String(index + 1), alertType: 1,
    severity: 2, status: Number(url.searchParams.get('status') || 1), title: `การเชื่อมต่อกล้อง ${device.deviceCode}`,
    message: 'ตรวจสอบสถานะการเชื่อมต่ออุปกรณ์และสัญญาณเครือข่าย', device: { id: device.id, code: device.deviceCode, name: device.name },
    occurredAt: at, acknowledgedAt: null, acknowledgedBy: null, resolvedAt: null, resolvedBy: null,
    resolvedBySystem: false, availableActions: ['acknowledge', 'resolve'] })));
  if (endpoint === '/audit-logs/actions') return { data: ['auth.login', 'work-order.view'], total: 2 };
  if (endpoint === '/audit-logs') return paged(users.map((row, index) => ({ id: String(index + 1), occurredAt: at,
    userId: row.id, actorUsername: row.username, actorRole: 'OPERATOR', action: 'auth.login', resourceType: 'user',
    resourceId: row.id, result: 1, httpMethod: 'POST', requestPath: '/api/auth/login', ip: '127.0.0.1', correlationId: `qa-${index}` })));
  if (endpoint === '/settings') return { groups: [{ category: 'auth', items: [
    { key: 'auth.max-failed-logins', value: '5', valueType: 2, description: 'จำนวนครั้งที่ล็อกอินผิดได้', min: 3, max: 20 },
    { key: 'auth.lockout-minutes', value: '15', valueType: 2, description: 'ระยะเวลาล็อกบัญชี (นาที)', min: 1, max: 1440 },
  ] }, { category: 'matching', items: [{ key: 'matching.auto-link', value: 'false', valueType: 3, description: 'จับคู่ใบงานอัตโนมัติ' }] }], total: 3 };
  if (endpoint === '/dashboard/overview') return { generatedAt: at, cameras: { total: 8, online: 3, offline: 3, unknown: 2 },
    activeSessions: devices.map(device => ({ sessionId: device.id, deviceId: device.id, deviceCode: device.deviceCode, deviceName: device.name,
      platformState: device.platformState, startedAt: at, idleOrCharging: false })),
    workOrders: { planned: 3, open: 3, closedToday: 2, cancelledToday: 0 }, usage: {
      days: Array.from({ length: 7 }, (_, index) => ({ date: `2026-12-0${index + 1}`, usageSeconds: 10800 + index * 3600, camerasUsed: 3, sessions: 4 })),
      topCameras: devices.slice(0, 5).map(device => ({ deviceId: device.id, deviceCode: device.deviceCode, deviceName: device.name, usageSeconds: 10800, sessions: 3 })),
    } };
  throw new Error(`Missing API fixture: ${endpoint}`);
}

async function readPinnedHeadings(page) {
  const region = page.locator('main [data-slot="horizontal-scroll-viewport"]').first();
  if (!await region.count()) return null;
  const table = await region.evaluate(el => {
    if (el.scrollHeight <= el.clientHeight + 1) return null;
    el.scrollTop = el.scrollHeight;
    const stops = [...el.querySelectorAll('tbody button, tbody a[href]')].filter(stop => !stop.disabled && stop.getClientRects().length);
    stops.at(-1)?.focus();
    return { headingOffset: el.querySelector('thead th').getBoundingClientRect().top - el.getBoundingClientRect().top, stops: stops.length };
  });
  if (!table) return null;
  let coveredStops = 0;
  for (let step = 0; step < Math.min(table.stops, 40); step += 1) {
    if (await region.evaluate(el => el.querySelector('tbody').contains(document.activeElement) &&
      document.activeElement.getBoundingClientRect().top < el.querySelector('thead th').getBoundingClientRect().bottom)) coveredStops += 1;
    await page.keyboard.press('Shift+Tab');
  }
  await region.evaluate(el => { el.scrollTop = 0; document.activeElement.blur(); });
  return { ...table, coveredStops };
}

async function verifyInteractions(page, name, touch) {
  if (name === 'dashboard' && touch) {
    await page.getByRole('button', { name: 'เปิดเมนู', exact: true }).click();
    await page.getByRole('dialog').waitFor();
    await page.getByRole('dialog').getByRole('link', { name: 'ใบงาน', exact: true }).click();
    await page.waitForURL('**/work-orders');
    return 'Mobile navigation opens and reaches work orders';
  }
  if (name === 'live-wall') {
    if (touch) await page.getByRole('button', { name: 'เลือกกล้องสำหรับจอ 1', exact: true }).click();
    const search = page.locator('main aside').getByRole('searchbox');
    await search.fill('1000027');
    await page.waitForFunction(() => document.querySelectorAll('main aside ul li').length === 1);
    await search.fill('');
    await page.getByRole('button', { name: 'ซ่อนรายชื่อกล้อง' }).click();
    await search.waitFor({ state: 'hidden' });
    const layout = page.getByRole('button', { name: 'แบ่ง 4 จอ', exact: true });
    await layout.click();
    await page.getByRole('button', { name: 'แบ่ง 4 จอ', exact: true, pressed: true }).waitFor();
    assert.equal(await layout.getAttribute('aria-pressed'), 'true');
    await page.waitForFunction(() => document.querySelectorAll('[data-slot="live-wall-tile"]').length === 4);
    return 'Camera search filters the list; wall switches to four screens';
  }
  if (name === 'work-orders') {
    const main = page.locator('main');
    const search = main.getByRole('searchbox');
    const tabs = main.getByRole('tablist', { name: 'สถานะใบงาน' });
    assert.ok((await search.boundingBox()).x <= (await tabs.boundingBox()).x);
    assert.ok(await tabs.evaluate(el => el.scrollWidth <= el.clientWidth));
    assert.ok(await page.locator('.app-shell').evaluate(el => {
      const rect = el.getBoundingClientRect();
      return parseFloat(getComputedStyle(el).borderRadius) > 0 && rect.bottom <= innerHeight;
    }), 'Rounded application frame should fit the viewport');
    await page.getByRole('button', { name: 'ดูข้อมูลใบงาน WO-2026-0001', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.waitFor();
    assert.ok((await dialog.innerText()).includes('WO-2026-0001'));
    await dialog.screenshot({ path: path.join(output, `work-order-dialog-${page.viewportSize().width}.png`) });
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(new URL(page.url()).pathname, '/work-orders');
    return 'Work-order details open and Escape returns to the list';
  }
  if (name === 'work-order-detail') {
    await page.getByRole('link', { name: 'กลับไปรายการใบงาน', exact: true }).click();
    await page.waitForURL('**/work-orders');
    return 'Back action reaches the work-order list';
  }
  if (name === 'tracking') {
    if (touch) await page.getByRole('button', { name: 'รายการกล้อง', exact: true }).click();
    const search = touch ? page.getByRole('dialog').getByRole('searchbox') : page.locator('main aside').getByRole('searchbox');
    await search.fill('1000027');
    await page.waitForFunction(() => [...document.querySelectorAll('ul[aria-label="รายการกล้อง"]')].some(list => list.getBoundingClientRect().width && list.children.length === 1));
    await search.fill('');
    if (touch) await page.keyboard.press('Escape');
    return 'Map camera directory opens and filters by device code';
  }
  if (name === 'history') {
    if (touch) await page.getByRole('button', { name: 'ตัวเลือกและลำดับเส้นทาง', exact: true }).click();
    const camera = page.getByRole('combobox', { name: 'กล้อง', exact: true });
    await camera.fill('1000028');
    await page.getByRole('option', { name: /1000028/ }).click();
    assert.equal(new URL(page.url()).searchParams.get('deviceId'), '2');
    await page.getByRole('button', { name: 'ล้างข้อมูล', exact: true }).click();
    await page.waitForFunction(() => [...document.querySelectorAll('input[role="combobox"]')].filter(el => el.getBoundingClientRect().width).every(el => el.value === ''));
    assert.equal(await camera.inputValue(), '');
    if (touch) await page.keyboard.press('Escape');
    return 'History camera selection updates the URL; clear resets it';
  }
  if (name === 'evidence') {
    if (touch) {
      const cluster = page.getByRole('button', { name: /เลือกจากวิดีโอ 3 ช่วง/ });
      await cluster.scrollIntoViewIfNeeded();
      const box = await cluster.boundingBox();
      assert.ok(box.width >= 44 && box.height >= 44, 'Timeline clips need a touch target');
      await cluster.tap({ position: { x: 3, y: 3 } });
      const choices = page.getByRole('dialog').getByRole('button');
      await choices.nth(1).tap();
      await page.getByRole('dialog').waitFor({ state: 'hidden' });
      assert.equal(await page.locator('.evidence-file-list > li > button').nth(1).getAttribute('aria-pressed'), 'true');
    }
    await page.locator('.evidence-file-list > li > button').first().click();
    assert.equal(await page.getByRole('button', { name: 'ดูย้อนหลัง', exact: true }).isEnabled(), true);
    return 'Selecting a recording enables playback confirmation';
  }
  if (name === 'users') {
    await page.getByRole('button', { name: 'เพิ่มผู้ใช้', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.waitFor();
    const formSize = touch ? 44 : 36;
    const fieldHeights = await dialog.locator('input, select').evaluateAll(fields => fields.map(field => field.getBoundingClientRect().height));
    for (const height of fieldHeights) assert.equal(height, formSize, 'User dialog fields keep the form control size');
    const create = await dialog.getByRole('button', { name: 'เพิ่มผู้ใช้', exact: true }).boundingBox();
    assert.equal(create.height, formSize, 'User dialog action matches the fields');
    await dialog.screenshot({ path: path.join(output, `user-dialog-${page.viewportSize().width}.png`) });
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    return 'Add-user dialog opens and closes without saving';
  }
  if (name === 'entra-users') {
    if (touch) {
      const checkboxes = page.locator('.entra-directory [role="checkbox"]');
      const row = page.locator('.entra-table tbody [role="checkbox"]').first();
      await row.waitFor();
      assert.ok(await checkboxes.evaluateAll(items => items.every(item => item.offsetWidth >= 44 && item.offsetHeight >= 44)));
      await row.tap({ position: { x: 3, y: 3 } });
      const all = page.locator('#entra-select-page');
      assert.equal(await all.getAttribute('aria-checked'), 'true');
      await all.tap({ position: { x: 41, y: 41 } });
      assert.equal(await row.getAttribute('aria-checked'), 'false');
    }
    const search = page.getByRole('searchbox');
    await search.fill('no-matching-account');
    await page.waitForFunction(() => document.querySelectorAll('main tbody tr').length === 0);
    await search.fill('');
    await page.waitForFunction(() => document.querySelectorAll('main tbody tr').length === 1);
    return 'Entra search shows no matches and restores the directory';
  }
  if (name === 'devices') {
    const search = page.getByRole('searchbox', { name: 'ค้นหากล้อง' });
    const table = page.getByRole('table');
    await table.waitFor();
    if (touch) {
      const tabs = page.getByRole('tablist', { name: 'สถานะกล้อง' }).getByRole('tab');
      assert.equal(await tabs.count(), 5);
      assert.ok(await tabs.evaluateAll(items => items.every(item => item.offsetWidth >= 44 && item.offsetHeight >= 44)));
      assert.ok(await tabs.evaluateAll(items => new Set(items.map(item => item.offsetTop)).size <= 2));
    }
    assert.equal(await table.evaluate(el => el.scrollWidth > el.parentElement.clientWidth), false);
    const codeLines = await table.getByText('1000027', { exact: true }).evaluate(el => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getClientRects().length;
    });
    assert.equal(codeLines, 1, 'Camera code should fit on one line');
    await page.getByRole('tab', { name: /ออฟไลน์/ }).click();
    await search.fill('BWC-0002');
    await page.waitForFunction(() => document.querySelectorAll('main tbody tr').length === 1);
    assert.equal(await table.getByRole('button').getAttribute('aria-disabled'), 'true');
    await search.fill('');
    await page.getByRole('tab', { name: /หายจาก DSS/ }).click();
    await table.getByText('1000032').waitFor();
    await page.getByRole('tab', { name: /ทั้งหมด/ }).click();
    await page.getByRole('tab', { name: /ทั้งหมด/, selected: true }).waitFor();
    assert.equal(await table.locator('tbody tr').count(), devices.length);
    return 'Camera status, serial search, unavailable live action and missing DSS filter';
  }
  if (name === 'notifications') {
    const tab = page.getByRole('tab', { name: /รับทราบแล้ว/ });
    await tab.click();
    assert.equal(await tab.getAttribute('aria-selected'), 'true');
    return 'Notification status tabs switch';
  }
  if (name === 'audit-logs') {
    const action = page.locator('#audit-action');
    await action.fill('auth.login');
    await page.getByRole('option', { name: 'auth.login', exact: true }).click();
    assert.equal(await action.inputValue(), 'auth.login');
    return 'Searchable audit action filter selects an action';
  }
  if (name === 'settings') {
    const input = page.locator('main input').first();
    const value = await input.inputValue();
    await input.fill('6');
    await input.locator('..').locator('button').last().click();
    assert.equal(await input.inputValue(), value);
    return 'Editing a setting exposes actions; reset restores its value';
  }
  return 'Page loads with its expected heading';
}

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ headless: true,
    ...(process.env.LAYOUT_QA_BROWSER ? { executablePath: process.env.LAYOUT_QA_BROWSER } : {}) });
  const results = [];
  const failures = [];
  try {
    for (const width of widths) {
      const viewport = { width, height: width === 1280 ? 720 : width < 768 ? 844 : width < 1440 ? 768 : 900 };
      const touch = width < 1024;
      const context = await browser.newContext({ viewport, isMobile: touch, hasTouch: touch, locale: 'th-TH', reducedMotion: 'reduce' });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.routeWebSocket('**/socket.io/**', socket => {
        socket.send('0{"sid":"layout-qa","upgrades":[],"pingInterval":25000,"pingTimeout":20000}');
        socket.onMessage(message => {
          if (String(message).startsWith('40')) socket.send('40{"sid":"layout-qa"}');
          if (message === '2') socket.send('3');
        });
      });
      await context.route('**/api/**', async route => {
        try {
          const url = new URL(route.request().url());
          if (url.pathname.endsWith('/auth/refresh') && new URL(page.url()).pathname === '/login') {
            return await route.fulfill({ status: 401, json: { message: 'No session in login fixture' } });
          }
          await route.fulfill({ json: response(url) });
        } catch (error) {
          errors.push(error.message);
          await route.fulfill({ status: 500, json: { message: error.message } });
        }
      });
      for (const [name, route] of routes) {
        if (selectedPages && !selectedPages.includes(name)) continue;
        const start = errors.length;
        try {
          await page.goto(`${base}${route}`);
          await page.locator('h1').first().waitFor({ state: 'attached' });
          await page.waitForFunction(() => [...document.querySelectorAll('[aria-busy="true"]')].every(el => !el.getClientRects().length));
          await page.evaluate(() => document.fonts.ready);
          const metrics = await page.evaluate(() => {
            const main = document.querySelector('main') || document.body;
            const visible = element => element.getBoundingClientRect().width > 0 && element.getBoundingClientRect().height > 0;
            const control = [...main.querySelectorAll('input:not([type="checkbox"]), select')].filter(visible);
            return { overflow: document.documentElement.scrollWidth > innerWidth, title: document.title,
              shellScrolls: Boolean(document.querySelector('.app-shell')) && document.documentElement.scrollHeight > innerHeight,
              heading: main.querySelector('h1')?.textContent, controls: control.map(el => ({ id: el.id, height: el.getBoundingClientRect().height })),
              tableTop: main.querySelector('table')?.getBoundingClientRect().top ?? null,
              pageOverflow: main.scrollHeight - main.clientHeight,
              stripBelowPanels: main.getBoundingClientRect().bottom - parseFloat(getComputedStyle(main).paddingBottom) -
                Math.max(...[...main.querySelectorAll('[role="region"]')].map(panel => panel.getBoundingClientRect().bottom)),
              errors: [...main.querySelectorAll('[role="alert"]')].filter(visible).map(el => el.textContent),
              text: main.innerText.slice(0, 1000),
            };
          });
          assert.equal(metrics.overflow, false, `${name}: horizontal page overflow`);
          assert.equal(metrics.shellScrolls, false, `${name}: the document scrolls behind the application frame`);
          if (!touch && name !== 'login') {
            const sidebar = page.locator('aside[data-variant="desktop"]');
            const nav = sidebar.locator('nav');
            assert.equal(await nav.getByRole('link').count(), 13, `${name}: incomplete admin menu`);
            assert.ok(await nav.evaluate(el => el.scrollHeight <= el.clientHeight), `${name}: sidebar requires scrolling`);
            assert.ok(await sidebar.locator('footer').isVisible(), `${name}: missing sidebar footer`);
          }
          const pinned = touch ? null : await readPinnedHeadings(page);
          if (!touch && width >= scrollsInsideFrom[name]) assert.ok(pinned, `${name}: the rows scroll the page instead of the table`);
          if (pinned) {
            assert.ok(Math.abs(pinned.headingOffset) <= 1, `${name}: column headings leave the view with the rows`);
            assert.equal(pinned.coveredStops, 0, `${name}: column headings cover the focused control`);
          }
          if (name === 'dashboard' && width === 1440) {
            assert.equal(metrics.pageOverflow, 0, 'Dashboard should fit a 1440 x 900 window');
            assert.ok(Math.abs(metrics.stripBelowPanels) < 1, 'Dashboard should reach the bottom of the page without an empty strip');
          }
          assert.ok(metrics.heading, `${name}: missing page heading`);
          assert.equal(metrics.errors.length, 0, `${name}: unexpected alert ${metrics.errors.join('; ')}`);
          if (compact && !touch && name !== 'login') for (const control of metrics.controls) {
            assert.ok(control.height >= 36 && control.height <= 40, `${name}: ${control.id} is ${control.height}px`);
          }
          if (touch) for (const control of metrics.controls) assert.ok(control.height >= 44, `${name}: touch input smaller than 44px`);
          if (name === 'login') for (const control of metrics.controls) assert.equal(control.height, 46, 'Login retains 46px fields');
          assert.deepEqual(errors.slice(start), [], `${name}: runtime or fixture errors`);
          await page.screenshot({ path: path.join(output, `${name}-${viewport.width}.png`), fullPage: false });
          const interaction = process.argv.includes('--interactions') ? await verifyInteractions(page, name, touch) : 'Not requested';
          assert.deepEqual(errors.slice(start), [], `${name}: interaction runtime or fixture errors`);
          results.push({ page: name, viewport: viewport.width, ...metrics, interaction, text: undefined });
          console.log(`PASS ${name} ${viewport.width}`);
        } catch (error) {
          failures.push({ page: name, viewport: viewport.width, message: error.message });
          await page.screenshot({ path: path.join(output, `${name}-${viewport.width}-failure.png`) });
          console.log(`FAIL ${name} ${viewport.width}: ${error.message.slice(0, 300)}`);
        }
      }
      await context.close();
    }
  } finally {
    await browser.close();
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ results, failures }, null, 2));
  }
  assert.deepEqual(failures, [], 'Layout checks failed; see results.json');
})().catch(error => { console.error(error.message); process.exitCode = 1; });
