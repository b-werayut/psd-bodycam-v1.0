import { DownlinkPlayer } from './downlink';
import { playbackProcessorOptions, TALK_PROCESSOR } from './workletProtocol';

declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor();
}
declare function registerProcessor(
  name: string,
  processorCtor: new (options: AudioWorkletNodeOptions) => AudioWorkletProcessor,
): void;

class TalkPlaybackProcessor extends AudioWorkletProcessor {
  private readonly player: DownlinkPlayer;

  constructor(options: AudioWorkletNodeOptions) {
    super();
    const { sourceRate } = playbackProcessorOptions(options.processorOptions);
    this.player = new DownlinkPlayer(sourceRate, sampleRate);
    this.port.onmessage = (event: MessageEvent<unknown>) => {
      if (event.data instanceof ArrayBuffer) this.player.push(event.data);
    };
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const output = outputs[0];
    const firstChannel = output?.[0];
    if (output && firstChannel) {
      this.player.render(firstChannel);
      for (let channel = 1; channel < output.length; channel += 1) {
        output[channel]?.set(firstChannel);
      }
    }
    return true;
  }
}

registerProcessor(TALK_PROCESSOR.playback, TalkPlaybackProcessor);
