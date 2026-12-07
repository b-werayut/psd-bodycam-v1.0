import captureWorkletUrl from './capture.worklet.ts?worker&url';
import playbackWorkletUrl from './playback.worklet.ts?worker&url';
import type { PcmFrame } from './pcm';
import {
  isPcmFrame,
  TALK_PROCESSOR,
  type CaptureProcessorOptions,
  type PlaybackProcessorOptions,
} from './workletProtocol';

export const UPLINK_LOWPASS_HZ = 3400;

export type TalkAudioConfig = {
  uplinkSampleRate: number;
  downlinkSampleRate: number;
  frameSamples: number;
  onFrame: (frame: PcmFrame) => void;
};

export type TalkAudio = {
  connect(stream: MediaStream, config: TalkAudioConfig): Promise<void>;
  play(frame: ArrayBuffer): void;
  close(): void;
};

export function createTalkAudio(): TalkAudio {
  const context = new AudioContext({ latencyHint: 'interactive' });
  let source: MediaStreamAudioSourceNode | null = null;
  let lowpass: BiquadFilterNode | null = null;
  let capture: AudioWorkletNode | null = null;
  let playback: AudioWorkletNode | null = null;
  let closed = false;

  return {
    async connect(stream, config) {
      await context.audioWorklet.addModule(captureWorkletUrl);
      await context.audioWorklet.addModule(playbackWorkletUrl);
      if (closed) return;

      const captureOptions: CaptureProcessorOptions = {
        targetRate: config.uplinkSampleRate,
        frameSamples: config.frameSamples,
      };
      source = context.createMediaStreamSource(stream);
      lowpass = new BiquadFilterNode(context, {
        type: 'lowpass',
        frequency: UPLINK_LOWPASS_HZ,
        Q: Math.SQRT1_2,
      });
      capture = new AudioWorkletNode(context, TALK_PROCESSOR.capture, {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        channelCount: 1,
        channelCountMode: 'explicit',
        processorOptions: captureOptions,
      });
      capture.port.onmessage = (event: MessageEvent<unknown>) => {
        if (isPcmFrame(event.data)) config.onFrame(event.data);
      };
      source.connect(lowpass).connect(capture).connect(context.destination);

      const playbackOptions: PlaybackProcessorOptions = { sourceRate: config.downlinkSampleRate };
      playback = new AudioWorkletNode(context, TALK_PROCESSOR.playback, {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        processorOptions: playbackOptions,
      });
      playback.connect(context.destination);

      if (context.state === 'suspended') await context.resume();
    },

    play(frame) {
      playback?.port.postMessage(frame, [frame]);
    },

    close() {
      if (closed) return;
      closed = true;
      if (capture) capture.port.onmessage = null;
      source?.disconnect();
      lowpass?.disconnect();
      capture?.disconnect();
      playback?.disconnect();
      void context.close().catch(() => undefined);
    },
  };
}
