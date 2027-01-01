import { isDeepStrictEqual } from 'node:util';
import { readdirSync, readFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const origin = process.env.APP_URL || 'http://127.0.0.1:8080';
const account = {
  username: process.env.QA_USERNAME || 'viewer1',
  password: process.env.QA_PASSWORD || process.env.SEED_DEMO_PASSWORD || 'Demo@12345',
};
const guideFolder = fileURLToPath(new URL('../public/nwl-mpt230/', import.meta.url));
const request = origin.startsWith('https:') ? httpsRequest : httpRequest;
const inIframe = { 'sec-fetch-dest': 'iframe' };
const files = readdirSync(guideFolder, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => relative(guideFolder, join(entry.parentPath, entry.name)).replaceAll('\\', '/'));
const assets = files.filter((file) => file !== 'index.html');
let failures = 0;

function call(path, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const outgoing = request(origin, { path, method, headers }, (incoming) => {
      const chunks = [];
      incoming.on('data', (chunk) => chunks.push(chunk));
      incoming.on('error', reject);
      incoming.on('end', () => resolve({ status: incoming.statusCode, headers: incoming.headers, body: Buffer.concat(chunks) }));
    });
    outgoing.on('error', reject);
    outgoing.end(body);
  });
}

const post = (path, body, headers = {}) => call(path, {
  method: 'POST',
  headers: { 'content-type': 'application/json', ...headers },
  body: JSON.stringify(body),
});
const statusOf = async (path, options) => (await call(path, options)).status;
const answerOf = async (path, options) => {
  const { status, headers } = await call(path, options);
  return [status, headers.location ?? null];
};
const cookieIn = (answer, name) => (answer.headers['set-cookie'] ?? []).find((cookie) => cookie.startsWith(`${name}=`));
const firstPart = (cookie) => cookie.split(';')[0];
const sample = (extension) => `/nwl-mpt230/${assets.find((file) => file.endsWith(extension))}`;

function check(name, actual, expected) {
  const passed = isDeepStrictEqual(actual, expected);
  if (!passed) failures += 1;
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name}${passed ? '' : `\n      got  ${JSON.stringify(actual)}\n      want ${JSON.stringify(expected)}`}`);
}

async function filesWithout(expected, headers) {
  const answers = await Promise.all(assets.map(async (file) => [file, await expected(file, await call(`/nwl-mpt230/${file}`, { headers }))]));
  return answers.filter(([, passed]) => !passed).map(([file]) => file);
}

async function verifySignedOut() {
  console.log('--- signed out');
  check('/nwl-mpt230 goes to /nwl-mpt230/', await answerOf('/nwl-mpt230'), [302, '/nwl-mpt230/']);
  for (const page of ['/nwl-mpt230/', '/nwl-mpt230/index.html', '/nwl-mpt230/%69ndex.html']) {
    check(`${page} goes to the menu page`, await answerOf(page), [302, '/camera-guide']);
  }
  check('inside an iframe the guide answers 401, so the app never loads inside itself', await answerOf('/nwl-mpt230/', { headers: inIframe }), [401, null]);
  check(`all ${assets.length} files answer 401`, await filesWithout((_file, { status }) => status === 401), []);
  const image = sample('.webp').slice('/nwl-mpt230/'.length);
  for (const path of [
    `//nwl-mpt230//${image}`,
    `/nwl-mpt230/./${image}`,
    `/assets/../nwl-mpt230/${image}`,
    `/assets/%2e%2e/nwl-mpt230/${image}`,
    `/nwl-mpt230%2F${image.replaceAll('/', '%2F')}`,
    `/%6Ewl-mpt230/${image}`,
  ]) check(`another spelling of a file answers 401: ${path}`, await statusOf(path), 401);
  check('a file that does not exist answers 401 too', await statusOf('/nwl-mpt230/nope.png'), 401);
  check('a made-up cookie answers 401', await statusOf(sample('.webp'), { headers: { cookie: 'camera_guide=made-up' } }), 401);
  check('the access check cannot be called from outside', await statusOf('/_camera-guide/access'), 404);
  check('the cookie needs a signed-in user', (await post('/api/camera-guide/session')).status, 401);
  const forged = await call('/api/camera-guide/open?ticket=made-up');
  check('a made-up ticket answers 401 without a cookie', [forged.status, JSON.parse(forged.body).code, cookieIn(forged, 'camera_guide')], [401, 'CAMERA_GUIDE_TICKET_INVALID', undefined]);
}

async function verifySignedIn() {
  console.log(`--- signed in as ${account.username}`);
  const login = await post('/api/auth/login', account);
  if (login.status !== 200) throw new Error(`Login as ${account.username} failed: ${login.status} ${login.body}`);
  const bearer = { authorization: `Bearer ${JSON.parse(login.body).accessToken}` };
  const session = await post('/api/camera-guide/session', undefined, bearer);
  const issued = cookieIn(session, 'camera_guide') ?? '';
  check('the cookie is httpOnly and only for the guide', [session.status, issued.includes('HttpOnly'), issued.includes('Path=/nwl-mpt230/;')], [204, true, true]);
  const cookie = { cookie: firstPart(issued) };

  check(`all ${assets.length} files open, unchanged, and are not stored by shared caches`, await filesWithout((file, answer) => answer.status === 200
    && answer.headers['cache-control'] === 'private, no-cache'
    && answer.body.equals(readFileSync(join(guideFolder, file))), cookie), []);
  const guide = await call('/nwl-mpt230/', { headers: cookie });
  check('/nwl-mpt230/ is the guide', [guide.status, guide.headers['cache-control'], guide.body.equals(readFileSync(join(guideFolder, 'index.html')))], [200, 'private, no-cache', true]);
  check('the guide opens inside an iframe', await statusOf('/nwl-mpt230/', { headers: { ...cookie, ...inIframe } }), 200);
  for (const path of ['/nwl-mpt230/nope.png', '/nwl-mpt230/other/page', '/nwl-mpt230/assets/']) {
    check(`${path} answers 404, never the React app`, await answerOf(path, { headers: cookie }), [404, null]);
  }
  const { etag } = (await call(sample('.webp'), { headers: cookie })).headers;
  for (const known of [etag, '*']) check(`an unchanged file answers 304 to If-None-Match ${known}`, await statusOf(sample('.webp'), { headers: { ...cookie, 'if-none-match': known } }), 304);
  check('a part of a clip answers 206', await statusOf(sample('.mp4'), { headers: { ...cookie, range: 'bytes=0-99' } }), 206);
  check('HEAD opens the guide', await statusOf('/nwl-mpt230/', { method: 'HEAD', headers: cookie }), 200);
  const burst = await Promise.all(Array.from({ length: 300 }, () => statusOf(sample('.svg'), { headers: cookie })));
  check('300 files at once meet no limit', [...new Set(burst)], [200]);

  const refresh = firstPart(cookieIn(login, 'refresh_token') ?? '');
  const logout = await post('/api/auth/logout', undefined, { ...bearer, cookie: refresh });
  check('signing out clears the cookie', [logout.status, (cookieIn(logout, 'camera_guide') ?? '').startsWith('camera_guide=;')], [204, true]);
}

async function verifyOtherRoutes() {
  console.log('--- the rest of the site');
  for (const page of ['/login', '/devices', '/camera-guide', '/no/such/page']) check(`${page} is the React app`, await statusOf(page), 200);
  check('a missing build file answers 404', await statusOf('/assets/missing.js'), 404);
  check('the API answers', await statusOf('/api/health'), 200);
  check('the API still asks for a token', await statusOf('/api/devices'), 401);
  const socket = await call('/socket.io/?EIO=4&transport=polling');
  check('Socket.IO shakes hands', [socket.status, socket.body.toString().startsWith('0{"sid"')], [200, true]);
}

await verifySignedOut();
await verifySignedIn();
await verifyOtherRoutes();
console.log(failures === 0 ? '\nAll checks passed' : `\n${failures} checks failed`);
process.exitCode = failures === 0 ? 0 : 1;
