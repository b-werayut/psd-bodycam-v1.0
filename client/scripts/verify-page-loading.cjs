const assert = require('node:assert/strict');
const fs = require('node:fs');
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
  if (p === '/devices/sync') return { vendorTotal: 1, complete: true, created: 0, updated: 0, missing: 0, reappeared: 0, skipped: 0, createdCodes: [], missingCodes: [], reappearedCodes: [], skippedItems: [] };
  if (p === '/tracking/positions') return { data: [{ ...camera, deviceId: '1', lat: null, lng: null, speedKph: null, heading: null, lastFixAt: null, fixValid: null, platformStatusFetchedAt: null }], total: 1, fixActiveSeconds: 150 };
  if (p === '/camera-guide/session') return {};
  if (p === '/streams/sessions') return { data: [], limit: 4 };
  if (p === '/evidence-exports/policy') return { maxMinutes: 120 };
  if (p === '/work-orders') return paged([order]);
  if (p === '/work-orders/1') return order;
  if (/^\/work-orders\/1\/(cameras|events)$/.test(p)) return paged();
  if (p === '/users/entra-directory') return { dryRun: true, entraTotal: 0, entraFetched: 0, entraDroppedByDomain: 0, filteredAtGraph: false, allowedDomains: [], domainFilteredAtGraph: false, domainField: 'mail', applied: 0, unchanged: 0, updates: [], missingInSystem: [], notInEntra: [], conflicts: [], entraUsers: [], entraFields: [] };
  if (p === '/users') return paged();
  if (p === '/users/activation-requests') return { data: [], awaitingCode: [] };
  if (p === '/users/setup-code-requests') return [];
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
  const routes = ['/', '/live-wall', '/evidence', '/tracking', '/tracking?view=history', '/tracking/history', '/users', '/entra-users', '/work-orders', '/work-orders/1', '/camera-guide', '/notifications', '/audit-logs', '/settings', '/login', '/missing-page'];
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
      const loadingSelector = route === '/login' ? '.auth-login-loading' : '.nwl-skeleton-shimmer';
      if (route !== '/missing-page') {
        await main.locator(loadingSelector).first().waitFor({ state: 'visible', timeout: 10000 });
        if (route === '/login') {
          assert.equal(await main.locator('[data-loading-layout]').count(), 0, 'login: no generic skeleton flash');
          assert.equal(await main.locator('.auth-login-card').count(), 0, 'login: card enters only when ready');
        }
        await page.screenshot({ path: path.join(output, label + '-loading.png') });
        await page.setViewportSize({ width: 390, height: 844 });
        if (route === '/live-wall') await main.getByRole('button', { name: 'แสดงรายชื่อกล้อง', exact: true }).click();
        try {
          await main.locator(loadingSelector + ':visible').first().waitFor({ state: 'visible', timeout: 5000 });
        } catch (error) {
          await page.screenshot({ path: path.join(output, label + '-mobile-loading-failure.png') });
          console.error(JSON.stringify({ route, skeletons: await main.locator('.nwl-skeleton-shimmer').evaluateAll(elements => elements.map(element => ({ box: element.getBoundingClientRect().toJSON(), parent: element.parentElement.getBoundingClientRect().toJSON(), classes: element.className }))) }));
          throw error;
        }
        await page.setViewportSize({ width: 1440, height: 960 });
      }
      release();
      await page.waitForFunction(() => document.querySelector('main') && !document.querySelector('main [aria-busy="true"]'), null, { timeout: 15000 });
      assert.ok((await main.innerText()).trim().length > 10, route + ': content is present');
      assert.equal(await page.locator('vite-error-overlay').count(), 0);
      assert.deepEqual(errors, [], route + ': no runtime errors');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), route + ': no horizontal overflow');
      await page.screenshot({ path: path.join(output, label + '-ready.png') });
      await page.setViewportSize({ width: 390, height: 844 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), route + ': mobile no horizontal overflow');
      results.push({ route, loading: route === '/missing-page' ? 'static page' : route === '/login' ? 'login background' : 'skeleton', ready: true, mobile: true, errors });
      console.log(JSON.stringify(results.at(-1)));
      await context.close();
    }
    assert.deepEqual([...unknown], []);
    fs.writeFileSync(path.join(output, 'routes.json'), JSON.stringify(results, null, 2));
  } finally { await browser.close(); }
}

async function verifyHintsAppearInPlace(page, mode) {
  await page.evaluate(() => {
    window.hintSpots = {};
    const watch = () => {
      const hint = document.querySelector('[data-slot=tooltip]');
      if (hint) {
        const { left, top } = hint.getBoundingClientRect();
        (window.hintSpots[hint.textContent] ??= []).push(Math.round(left) + ',' + Math.round(top));
      }
      window.hintWatch = requestAnimationFrame(watch);
    };
    watch();
  });
  const hint = page.locator('[data-slot=tooltip]');
  const columns = page.locator('main [role=img][data-tooltip]');
  const controls = [columns.first(), columns.nth(1), columns.last()];
  for (const control of controls) {
    await control.hover();
    await hint.filter({ hasText: await control.getAttribute('data-tooltip') }).waitFor();
    await page.waitForTimeout(300);
  }
  for (const button of await page.locator('header button:visible').all()) {
    await button.hover();
    await page.waitForTimeout(600);
    assert.equal(await hint.count(), 0, mode + ': header buttons show no hint');
  }
  const spots = await page.evaluate(() => {
    cancelAnimationFrame(window.hintWatch);
    return window.hintSpots;
  });
  assert.equal(Object.keys(spots).length, controls.length, mode + ': every control shows its hint');
  for (const [text, seen] of Object.entries(spots)) assert.deepEqual([...new Set(seen)], [seen.at(-1)], mode + ': hint "' + text + '" appears in place');
}

async function verifyMotion() {
  const browser = await playwright().chromium.launch({ channel: 'chrome', headless: true });
  const reports = [];
  try {
    for (const mode of ['normal', 'reduced', 'fallback']) {
      const directory = path.join(output, 'motion', mode);
      fs.mkdirSync(directory, { recursive: true });
      const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, reducedMotion: mode === 'reduced' ? 'reduce' : 'no-preference', locale: 'th-TH' });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.route('**/api/**', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify(fixture(route.request().url())) }));
      await page.routeWebSocket('**/socket.io/**', ws => ws.close({ code: 1000, reason: 'Isolated motion check' }));
      await page.addInitScript(({ fallback }) => {
        window.motionSamples = [];
        window.contentEntries = [];
        document.addEventListener('animationstart', event => {
          if (event.animationName === 'page-content-enter' && !event.pseudoElement && event.target.closest('main')) {
            window.contentEntries.push(getComputedStyle(event.target).animationDuration);
            if (fallback) window.motionSamples.push({ fallback: true, ready: true });
          }
        });
        window.pauseMotion = false;
        if (fallback) {
          Object.defineProperty(document, 'startViewTransition', { value: undefined });
          return;
        }
        const original = document.startViewTransition.bind(document);
        document.startViewTransition = (...args) => {
          const sample = { ready: false, finished: false, animations: [] };
          window.motionSamples.push(sample);
          const transition = original(...args);
          transition.ready.then(() => {
            window.motionAnimations = document.getAnimations().filter(animation => /page-content|view-transition/.test(animation.animationName || ''));
            sample.animations = window.motionAnimations.map(animation => ({ name: animation.animationName, duration: animation.effect.getTiming().duration, delay: animation.effect.getTiming().delay }));
            if (window.pauseMotion) window.motionAnimations.forEach(animation => { animation.pause(); animation.currentTime = 0; });
            sample.ready = true;
          }).catch(() => {});
          transition.finished.then(() => { sample.finished = true; }).catch(() => {});
          return transition;
        };
      }, { fallback: mode === 'fallback' });
      await page.goto(origin + '/', { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: 'แดชบอร์ด', exact: true }).waitFor();
      const brand = page.locator('img[alt="PSD Body Worn Camera"]:visible');
      const loadedBrandBounds = await brand.boundingBox();
      let restoreSession;
      const sessionPending = new Promise(resolve => { restoreSession = resolve; });
      await page.route('**/api/auth/refresh', async route => {
        await sessionPending;
        await route.fallback();
      }, { times: 1 });
      await page.reload({ waitUntil: 'domcontentloaded' });
      try {
        await page.getByRole('status', { name: 'กำลังตรวจสอบการเข้าสู่ระบบ' }).waitFor();
        assert.deepEqual(await brand.boundingBox(), loadedBrandBounds, 'Sidebar brand stays in position during reload');
        assert.equal(await page.locator('[data-loading-layout]').count(), 0, 'Session restore has no full-page skeleton');
      } finally { restoreSession(); }
      await page.getByRole('heading', { name: 'แดชบอร์ด', exact: true }).waitFor();
      await page.waitForLoadState('networkidle');
      const reloadEntries = await page.evaluate(() => window.contentEntries);
      assert.deepEqual(reloadEntries, mode === 'reduced' ? [] : ['0.14s'], mode + ': content entrance on reload');
      await verifyHintsAppearInPlace(page, mode);
      if (mode === 'normal') await page.screenshot({ path: path.join(directory, 'dashboard-reload.png') });
      await page.evaluate(() => { window.motionSamples = []; window.pauseMotion = true; });
      const link = page.locator('aside[data-variant=desktop] a[href="/work-orders"]');
      await link.focus();
      await link.press('Enter');
      await page.waitForURL('**/work-orders');
      await page.waitForFunction(() => window.motionSamples.some(sample => sample.ready));
      const samples = await page.evaluate(() => window.motionSamples);
      const entriesAfterNavigation = await page.evaluate(() => window.contentEntries.length);
      assert.equal(entriesAfterNavigation - reloadEntries.length, mode === 'fallback' ? 1 : 0, 'Menu navigation plays a single entrance');
      if (mode === 'normal') {
        const incoming = samples.flatMap(sample => sample.animations).find(animation => animation.name === 'page-content-enter');
        const outgoing = samples.flatMap(sample => sample.animations).find(animation => animation.name === 'page-content-leave');
        assert.ok(incoming && outgoing, 'Native content transition runs');
        assert.ok(incoming.delay >= outgoing.delay + outgoing.duration, 'Incoming page waits for the outgoing page');
      }
      if (mode === 'reduced') assert.ok(samples.every(sample => sample.animations.length === 0), 'Reduced motion removes route animation');
      for (let frame = 0; frame < 7; frame++) {
        if (mode === 'normal') {
          const time = [0, 30, 60, 90, 120, 160, 200][frame];
          await page.evaluate(time => window.motionAnimations.forEach(animation => { animation.currentTime = time; }), time);
          const visibility = await page.evaluate(() => ({
            old: Number(getComputedStyle(document.documentElement, '::view-transition-old(page-content)').opacity),
            next: Number(getComputedStyle(document.documentElement, '::view-transition-new(page-content)').opacity),
          }));
          if (time < 60) assert.equal(visibility.next, 0, 'Incoming page stays hidden during exit');
          else assert.equal(visibility.old, 0, 'Outgoing page is gone before entry');
        }
        await page.screenshot({ path: path.join(directory, 'frame-' + String(frame).padStart(2, '0') + '.png'), clip: { x: 232, y: 56, width: 1208, height: 904 } });
      }
      if (mode === 'normal') await page.evaluate(() => window.motionAnimations.forEach(animation => animation.finish()));
      await page.evaluate(() => { window.pauseMotion = false; });
      await page.getByRole('heading', { name: 'ใบงาน', exact: true }).waitFor();
      await page.locator('aside[data-variant=desktop] a[href="/users"]').click();
      await page.locator('aside[data-variant=desktop] a[href="/settings"]').click();
      await page.waitForURL('**/settings');
      await page.getByRole('heading', { name: 'ตั้งค่าระบบ', exact: true }).waitFor();
      const navigated = [];
      if (mode === 'normal') {
        const entries = await page.locator('aside[data-variant=desktop] nav a').evaluateAll(links => links.map(link => ({ href: link.getAttribute('href'), label: link.getAttribute('aria-label') })));
        for (const entry of entries) {
          const before = await page.evaluate(() => window.motionSamples.length);
          await page.locator('aside[data-variant=desktop]').getByRole('link', { name: entry.label, exact: true }).click();
          await page.waitForURL(url => url.pathname + url.search === entry.href);
          await page.waitForFunction(count => window.motionSamples.slice(count).some(sample => sample.ready && sample.animations.some(animation => animation.name === 'page-content-enter')), before);
          navigated.push(entry.href);
        }
      }
      await page.setViewportSize({ width: 390, height: 844 });
      await page.getByRole('button', { name: 'เปิดเมนู', exact: true }).click();
      await page.getByRole('dialog').getByRole('link', { name: 'ใบงาน', exact: true }).click();
      await page.waitForURL('**/work-orders');
      await page.waitForFunction(() => !document.querySelector('[role=dialog]'));
      await page.reload({ waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: 'ใบงาน', exact: true }).waitFor();
      assert.deepEqual(await page.evaluate(() => window.contentEntries), reloadEntries, 'Mobile deep-link reload matches dashboard entry');
      assert.ok(await page.getByRole('main').isVisible());
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      assert.deepEqual(errors, []);
      const report = { mode, source: 'Playwright native transition samples', region: [232, 56, 1208, 904], samples, reloadEntries, frames: 7, keyboard: true, interruptedNavigation: true, mobileNavigation: true, navigated, errors, limitations: ['Synthetic API; no backend/SSO/physical-device performance measurement', 'Impeccable capture rejected asynchronous animation starts; native animations sampled directly instead'] };
      fs.writeFileSync(path.join(directory, 'report.json'), JSON.stringify(report, null, 2));
      const montage = require('node:child_process').spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-start_number', '0', '-i', path.join(directory, 'frame-%02d.png'), '-vf', 'scale=360:-1,tile=7x1', '-frames:v', '1', path.join(directory, 'filmstrip.png')]);
      assert.equal(montage.status, 0, String(montage.stderr));
      reports.push(report);
      console.log(JSON.stringify({ mode, ...report.samples[0], keyboard: true, interruptedNavigation: true, mobile: true }));
      await context.close();
    }
    fs.writeFileSync(path.join(output, 'motion.json'), JSON.stringify(reports, null, 2));
  } finally { await browser.close(); }
}

(process.argv.includes('--motion') ? verifyMotion() : verify()).catch(error => { console.error(error.stack); process.exitCode = 1; });
