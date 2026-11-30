export const TALK_PROCESSOR = { capture: 'talk-capture', playback: 'talk-playback' } as const;

export type CaptureProcessorOptions = { targetRate: number; frameSamples: number };

export type PlaybackProcessorOptions = { sourceRate: number };
