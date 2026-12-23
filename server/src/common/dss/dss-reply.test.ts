import { expect, it } from 'vitest';
import { dssReplyCode, dssVideoUrl, parseDssBody } from './dss-reply';

it('parses a DSS body and names the problem when it is not JSON', () => {
  expect(parseDssBody('{"code":1000}')).toEqual({ code: 1000 });
  expect(() => parseDssBody('<html></html>')).toThrow('DSS returned an invalid JSON body');
});

it('reads the code and the video url of a DSS reply', () => {
  const payload = { code: 1000, data: { video_url: 'http://dss.test/live.m3u8' } };
  expect(dssReplyCode(payload)).toBe(1000);
  expect(dssVideoUrl(payload)).toBe('http://dss.test/live.m3u8');
});

it.each([[null], ['text'], [[]], [{ data: null }], [{ data: { video_url: 42 } }]])('reads %j as a reply without a code or a video url', (payload) => {
  expect(dssReplyCode(payload)).toBeUndefined();
  expect(dssVideoUrl(payload)).toBeNull();
});
