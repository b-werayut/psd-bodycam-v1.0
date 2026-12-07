export class LinearResampler {
  private readonly from: number;
  private readonly to: number;
  private offset = 0;
  private previous = 0;

  constructor(fromRate: number, toRate: number) {
    const valid = (rate: number) => Number.isFinite(rate) && rate > 0;
    if (!valid(fromRate) || !valid(toRate)) {
      throw new RangeError(`sample rate ต้องเป็นจำนวนบวก (ได้ ${fromRate} → ${toRate})`);
    }
    this.from = Math.round(fromRate);
    this.to = Math.round(toRate);
  }

  process(input: Float32Array): Float32Array {
    const limit = (input.length - 1) * this.to;
    const count = this.offset < limit ? Math.ceil((limit - this.offset) / this.from) : 0;
    const output = new Float32Array(count);
    let offset = this.offset;
    let left = this.previous;
    let start = -this.to;
    let written = 0;
    for (const right of input) {
      const end = start + this.to;
      while (offset < end) {
        const fraction = (offset - start) / this.to;
        output[written] = left + (right - left) * fraction;
        written += 1;
        offset += this.from;
      }
      left = right;
      start = end;
    }

    this.offset = offset - input.length * this.to;
    this.previous = left;
    return output;
  }
}
