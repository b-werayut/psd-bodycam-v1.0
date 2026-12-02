const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const origin = process.env.APP_URL || 'http://127.0.0.1:5173';
const output = process.env.QA_OUTPUT || path.join(os.tmpdir(), 'psd-page-loading');
const user = { id: 'qa', username: 'qa', firstName: 'ทดสอบ', lastName: 'หน้าจอ', email: 'qa@example.test', roleCode: 'SUPER_ADMIN', roleName: 'ผู้ดูแลระบบ', permissions: ['dashboard:view', 'tracking:view', 'tracking:history', 'streaming:view-live', 'streaming:live-wall', 'work-orders:read', 'playback:view', 'devices:read', 'users:read', 'users:manage', 'roles:manage', 'alerts:view', 'audit:view', 'settings:manage', 'evidence:export'] };
const paged = (data = []) => ({ data, page: 1, pageSize: 20, total: data.length });
const camera = { id: '1', deviceCode: '1000027', name: 'กล้องทดสอบ', platformState: 'offline', status: 1, streamingEnabled: true };
const booking = { id: '1', externalJobNo: 'QA-1', doNo: null, shNo: null, plannedStartAt: null, plannedEndAt: null, siteName: null, detail: false };
const order = { id: '1', workOrderNo: 'QA-1', title: 'ใบงานทดสอบหน้า', status: 1, needsReview: false, team: null, leader: null, booking, workWindow: null, openedAt: '2026-12-02T01:00:00Z', closedAt: null, lastActivityAt: null, cameras: [], rowVersion: 1, closeReason: null, reviewReasons: [], note: null, availableActions: [] };
const unknown = new Set();

function fixture(url, authenticated = true) {
  const p = new URL(url, origin).pathname.replace(/^\/api/, '');
  if (p === '/auth/refresh') return authenticated ? { accessToken: 'isolated-layout-fixture', user } : null;
  if (p === '/auth/config') return { sso: { enabled: false }, passwordLogin: { enabled: true } };
  if (p === '/auth/me') return user;
  if (p === '/dashboard/overview') return { generatedAt: '2026-12-02T08:00:00Z', cameras: { total: 1, online: 0, offline: 1, unknown: 0 }, activeSessions: [], workOrders: { planned: 0, open: 1, closedToday: 0, cancelledToday: 0 }, usage: { days: ['2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02'].map(date => ({ date, usageSeconds: 0, camerasUsed: 0, sessions: 0 })), topCameras: [] } };
  if (p === '/devices') return paged([camera]);
  if (p === '/tracking/positions') return { data: [{ ...camera, deviceId: '1', lat: null, lng: null, speedKph: null, heading: null, lastFixAt: null, fixValid: null, platformStatusFetchedAt: null }], total: 1, fixActiveSeconds: 150 };
  if (p === '/streams/sessions') return { data: [], limit: 4 };
  if (p === '/evidence-exports/policy') return { maxMinutes: 120 };
  if (p === '/work-orders') return paged([order]);
  if (p === '/work-orders/1') return order;
  if (/^\/work-orders\/1\/(cameras|events)$/.test(p)) return paged();
  if (p === '/users/entra-directory') return { dryRun: true, entraTotal: 0, entraFetched: 0, entraDroppedByDomain: 0, filteredAtGraph: false, allowedDomains: [], domainFilteredAtGraph: false, domainField: 'mail', applied: 0, unchanged: 0, updates: [], missingInSystem: [], notInEntra: [], conflicts: [], entraUsers: [], entraFields: [] };
  if (p === '/users') return paged();
  if (p === '/roles') return { ...paged(), reservedPermissions: [] };
  if (p === '/permissions' || p === '/audit-logs/actions' || p === '/audit-logs' || p === '/alerts') return paged();
  if (p === '/alerts/counts') return { new: 0, acknowledged: 0 };
  if (p === '/settings') return { groups: [], total: 0 };
  unknown.add(p);
  throw new Error('Missing fixture: ' + p);
}

function playwright() {
  if (process.env.PLAYWRIGHT_MODULE_PATH) return require(process.env.PLAYWRIGHT_MODULE_PATH);
  try { return require('playwright'); } catch {}
  const cache = path.join(process.env.LOCALAPPDATA || '', 'npm-cache', '_npx');
  for (const entry of fs.existsSync(cache) ? fs.readdirSync(cache) : []) {
    const candidate = path.join(cache, entry, 'node_modules', 'playwright');
    if (fs.existsSync(path.join(candidate, 'package.json'))) return require(candidate);
  }
  throw new Error('Playwright is required. Set PLAYWRIGHT_MODULE_PATH to an installed module.');
}

async function verify() {
  fs.mkdirSync(output, { recursive: true });
  const browser = await playwright().chromium.launch({ channel: 'chrome', headless: true });
  const routes = ['/', '/live-wall', '/evidence', '/tracking', '/tracking?view=history', '/tracking/history', '/users', '/entra-users', '/work-orders', '/work-orders/1', '/notifications', '/audit-logs', '/settings', '/login', '/missing-page'];
  const results = [];
  try {
    for (const route of routes) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, locale: 'th-TH', timezoneId: 'Asia/Bangkok' });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      let release;
      const pending = new Promise(resolve => { release = resolve; });
      await page.route('**/api/**', async request => {
        const p = new URL(request.request().url()).pathname;
        if ((!p.startsWith('/api/auth/') && p !== '/api/alerts/counts') || (route === '/login' && p === '/api/auth/config')) await pending;
        const json = fixture(request.request().url(), route !== '/login');
        await request.fulfill({ status: json === null ? 401 : 200, contentType: 'application/json', body: JSON.stringify(json) });
      });
      await page.routeWebSocket('**/socket.io/**', ws => ws.close({ code: 1000, reason: 'Isolated UI check' }));
      await page.route('**/*', request => {
        if (request.request().resourceType() === 'image' && !request.request().url().startsWith(origin)) return request.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64') });
        return request.fallback();
      });
      await page.goto(origin + route, { waitUntil: 'domcontentloaded' });
      const main = page.getByRole('main');
      await main.waitFor();
      const label = route.replace(/[^a-z0-9]/gi, '_') || 'dashboard';
      if (route !== '/missing-page') {
        await main.locator('.nwl-skeleton-shimmer').first().waitFor({ state: 'visible', timeout: 10000 });
        await page.screenshot({ path: path.join(output, label + '-loading.png') });
      }
      release();
      await page.waitForFunction(() => document.querySelector('main') && !document.querySelector('main .nwl-skeleton-shimmer'), null, { timeout: 15000 });
      assert.ok((await main.innerText()).trim().length > 10, route + ': content is present');
      assert.equal(await page.locator('vite-error-overlay').count(), 0);
      assert.deepEqual(errors, [], route + ': no runtime errors');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), route + ': no horizontal overflow');
      await page.screenshot({ path: path.join(output, label + '-ready.png') });
      await page.setViewportSize({ width: 390, height: 844 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), route + ': mobile no horizontal overflow');
      results.push({ route, loading: route === '/missing-page' ? 'static page' : 'skeleton', ready: true, mobile: true, errors });
      console.log(JSON.stringify(results.at(-1)));
      await context.close();
    }
    assert.deepEqual([...unknown], []);
    fs.writeFileSync(path.join(output, 'routes.json'), JSON.stringify(results, null, 2));
  } finally { await browser.close(); }
}

function serve() {
  const { WebSocketServer } = require('ws');
  const sockets = new WebSocketServer({ noServer: true });
  sockets.on('connection', ws => {
    ws.send('0' + JSON.stringify({ sid: 'qa', upgrades: [], pingInterval: 25000, pingTimeout: 20000, maxPayload: 1000000 }));
    ws.on('message', message => { if (String(message).startsWith('40')) ws.send('40{"sid":"qa"}'); else if (String(message) === '2') ws.send('3'); });
  });
  const target = new URL(origin);
  const server = http.createServer((request, response) => {
    if (request.url.startsWith('/api/')) {
      let data;
      try { data = fixture(request.url); } catch (error) { response.writeHead(500); return response.end(error.message); }
      return setTimeout(() => { response.writeHead(data === null ? 401 : 200, { 'content-type': 'application/json' }); response.end(JSON.stringify(data)); }, request.url.includes('/auth/') ? 0 : 350);
    }
    const proxy = http.request(new URL(request.url, origin), { method: request.method, headers: { ...request.headers, host: target.host } }, upstream => { response.writeHead(upstream.statusCode, upstream.headers); upstream.pipe(response); });
    proxy.on('error', error => { response.writeHead(502); response.end(error.message); });
    request.pipe(proxy);
  });
  server.on('upgrade', (request, socket, head) => {
    if (request.url.startsWith('/socket.io/')) return sockets.handleUpgrade(request, socket, head, ws => sockets.emit('connection', ws, request));
    const upstream = net.connect(Number(target.port), target.hostname, () => {
      upstream.write(request.method + ' ' + request.url + ' HTTP/1.1\r\n' + Object.entries({ ...request.headers, host: target.host }).map(([key, value]) => key + ': ' + value).join('\r\n') + '\r\n\r\n');
      if (head.length) upstream.write(head);
      socket.pipe(upstream).pipe(socket);
    });
    upstream.on('error', () => socket.destroy());
  });
  server.listen(5191, '127.0.0.1', () => console.log('Synthetic UI preview: http://127.0.0.1:5191'));
}

if (process.argv.includes('--serve')) serve();
else verify().catch(error => { console.error(error.stack); process.exitCode = 1; });
