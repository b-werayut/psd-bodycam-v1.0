export const TALK_JITTER = { prebufferMs: 80, maxMs: 300 } as const;

export type JitterBufferOptions = { sampleRate: number; prebufferMs: number; maxMs: number };

export class JitterBuffer {
  private readonly ring: Float32Array;
  private readonly prebuffer: number;
  private readIndex = 0;
  private size = 0;
  private buffering = true;

  constructor({ sampleRate, prebufferMs, maxMs }: JitterBufferOptions) {
    const capacity = Math.round((sampleRate * maxMs) / 1000);
    const prebuffer = Math.round((sampleRate * prebufferMs) / 1000);
    if (!(capacity > 0) || !(prebuffer > 0) || prebuffer > capacity) {
      throw new RangeError(
        `ค่า jitter buffer ไม่ถูกต้อง (sampleRate ${sampleRate} · prebuffer ${prebufferMs}ms · max ${maxMs}ms)`,
      );
    }
    this.ring = new Float32Array(capacity);
    this.prebuffer = prebuffer;
  }

  get bufferedSamples(): number {
    return this.size;
  }

  get playing(): boolean {
    return !this.buffering;
  }

  push(samples: Float32Array): void {
    const capacity = this.ring.length;
    const incoming =
      samples.length > capacity ? samples.subarray(samples.length - capacity) : samples;
    const overflow = this.size + incoming.length - capacity;
    if (overflow > 0) {
      this.readIndex = (this.readIndex + overflow) % capacity;
      this.size -= overflow;
    }

    const write = (this.readIndex + this.size) % capacity;
    const first = Math.min(incoming.length, capacity - write);
    this.ring.set(incoming.subarray(0, first), write);
    this.ring.set(incoming.subarray(first), 0);
    this.size += incoming.length;
    if (this.buffering && this.size >= this.prebuffer) this.buffering = false;
  }

  pullInto(target: Float32Array): void {
    target.fill(0);
    if (this.buffering) return;

    const capacity = this.ring.length;
    const available = Math.min(target.length, this.size);
    const first = Math.min(available, capacity - this.readIndex);
    target.set(this.ring.subarray(this.readIndex, this.readIndex + first));
    target.set(this.ring.subarray(0, available - first), first);
    this.readIndex = (this.readIndex + available) % capacity;
    this.size -= available;
    if (available < target.length) this.buffering = true;
  }
}
