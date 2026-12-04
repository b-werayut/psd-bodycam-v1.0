import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { remuxToMp4, type CollectedMedia, type MediaDeps } from './evidence-media';

vi.mock('node:child_process', () => ({ spawn: vi.fn() }));

const mapUrl = 'https://camera.test/init.mp4';
const url = 'https://camera.test/clip.m4s';
const segment = { url, durationSeconds: 4, sequence: 1 };
const media: CollectedMedia = { segments: [segment], mapUrl, inputFormat: 'mov' };

function fixture() {
  const child = new EventEmitter();
  const end = vi.fn();
  const stdin = Object.assign(new EventEmitter(), { write: vi.fn().mockReturnValue(true), end });
  const stderr = new PassThrough();
  const kill = vi.fn(() => { child.emit('close', null); return true; });
  const process = Object.assign(child, { stdin, stderr, kill });
  vi.mocked(spawn).mockReturnValue(process as unknown as ReturnType<typeof spawn>);
  const controller = new AbortController();
  const fetchBytes = vi.fn<MediaDeps['fetchBytes']>().mockImplementation(async (source) => Buffer.from(source === mapUrl ? 'init' : 'media'));
  const deps: MediaDeps = {
    fetchText: vi.fn(), fetchBytes, assertAllowed: vi.fn(), sleep: vi.fn(), now: Date.now,
  };
  const onProgress = vi.fn();
  const input = { media, deps, onProgress, outFile: 'fixture.mp4', ffmpegPath: 'fixture-ffmpeg', signal: controller.signal };
  return { child, controller, stdin, stderr, kill, fetchBytes, onProgress, input };
}

describe('evidence remux subprocess lifecycle', () => {
  beforeEach(() => vi.clearAllMocks());

  it('writes the initialization segment before media and counts only media as progress', async () => {
    const { child, stdin, input, onProgress } = fixture();
    stdin.end.mockImplementation(() => { child.emit('close', 0); });

    await expect(remuxToMp4(input)).resolves.toBeUndefined();

    expect(stdin.write.mock.calls.map(([bytes]) => bytes.toString())).toEqual(['init', 'media']);
    expect(onProgress.mock.calls).toEqual([[1, 1]]);
  });

  it('reports an FFmpeg exit before init without sending any media', async () => {
    const { child, stdin, stderr, input, fetchBytes } = fixture();
    fetchBytes.mockImplementationOnce(async () => {
      stderr.write('fixture failure\n');
      child.emit('close', 1);
      return Buffer.from('init');
    });

    await expect(remuxToMp4(input)).rejects.toMatchObject({ detail: 'ffmpeg stopped before the init segment: fixture failure' });

    expect(stdin.write).not.toHaveBeenCalled();
    expect(fetchBytes).toHaveBeenCalledOnce();
  });

  it('keeps spawn failures such as permission denial available for diagnostics', async () => {
    const { child, input, fetchBytes, stdin } = fixture();
    const denied = Object.assign(new Error('cannot execute FFmpeg'), { code: 'EACCES' });
    fetchBytes.mockImplementationOnce(async () => {
      child.emit('error', denied);
      return Buffer.from('init');
    });

    await expect(remuxToMp4(input)).rejects.toBe(denied);

    expect(stdin.write).not.toHaveBeenCalled();
  });

  it('identifies the segment that was incomplete when FFmpeg exited mid-feed', async () => {
    const { child, input, fetchBytes, onProgress } = fixture();
    fetchBytes.mockImplementation(async (source) => {
      if (source === url) child.emit('close', 1);
      return Buffer.from('fixture');
    });

    await expect(remuxToMp4(input)).rejects.toMatchObject({ detail: expect.stringContaining('ffmpeg stopped early at segment 1/1') });

    expect(onProgress).not.toHaveBeenCalled();
  });

  it.each([new Error('shutdown'), 'shutdown'])('manages cancellation while waiting for FFmpeg to close', async (reason) => {
    const { controller, stdin, input, kill } = fixture();
    stdin.end.mockImplementation(() => { controller.abort(reason); });

    const operation = remuxToMp4(input);
    if (reason instanceof Error) await expect(operation).rejects.toBe(reason);
    else await expect(operation).rejects.toMatchObject({ detail: 'aborted' });
    expect(kill).toHaveBeenCalledWith('SIGKILL');
  });
});

it.each([new Error('shutdown'), 'shutdown'])('reports cancellation while writing a media segment', async (reason) => {
  const { controller, stdin, input, onProgress } = fixture();
  stdin.write.mockReturnValueOnce(true).mockImplementationOnce(() => {
    controller.abort(reason);
    return false;
  });

  const operation = remuxToMp4(input);
  if (reason instanceof Error) await expect(operation).rejects.toBe(reason);
  else await expect(operation).rejects.toMatchObject({ detail: 'aborted' });
  expect(onProgress).not.toHaveBeenCalled();
});

it('propagates cancellation of a pending segment fetch without retrying it', async () => {
  const { controller, fetchBytes, input, onProgress } = fixture();
  const reason = new Error('segment fetch cancelled');
  fetchBytes
    .mockResolvedValueOnce(Buffer.from('init'))
    .mockImplementationOnce(async () => {
      controller.abort(reason);
      throw reason;
    });

  await expect(remuxToMp4(input)).rejects.toBe(reason);
  expect(fetchBytes).toHaveBeenCalledTimes(2);
  expect(onProgress).not.toHaveBeenCalled();
});

it('reports an FFmpeg process error received after the input closes', async () => {
  const { child, stdin, input } = fixture();
  const error = new Error('subprocess disconnected');
  stdin.end.mockImplementation(() => { child.emit('error', error); });

  await expect(remuxToMp4(input)).rejects.toBe(error);
});

it('reports a nonzero FFmpeg exit even if stderr is empty', async () => {
  const { child, stdin, input } = fixture();
  stdin.end.mockImplementation(() => { child.emit('close', 2); });

  await expect(remuxToMp4(input)).rejects.toMatchObject({ detail: 'ffmpeg exit 2' });
});
