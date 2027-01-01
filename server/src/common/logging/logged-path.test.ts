import { expect, it } from 'vitest';
import { loggedPath } from './logged-path';

it.each([
  ['/api/streams/token-secret/playlist.m3u8?s=sealed-secret', '/api/streams/***/playlist.m3u8'],
  ['/api/streams/token-secret/segment?s=sealed-secret', '/api/streams/***/segment'],
  ['/api/streams/token-secret/stop', '/api/streams/***/stop'],
  ['/api/evidence-exports/download?ticket=ticket-secret', '/api/evidence-exports/download'],
  ['/api/camera-guide/open?ticket=ticket-secret', '/api/camera-guide/open'],
  ['/api/users?search=someone%40example.test', '/api/users'],
  ['/api/streams/live', '/api/streams/live'],
  ['/api/work-orders/17', '/api/work-orders/17'],
  [undefined, ''],
])('writes %s as %s', (url, logged) => {
  expect(loggedPath(url)).toBe(logged);
});
