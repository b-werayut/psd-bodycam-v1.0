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
    const length = input.length;
    if (length === 0) return new Float32Array(0);

    const limit = (length - 1) * this.to;
    const count = this.offset < limit ? Math.ceil((limit - this.offset) / this.from) : 0;
    const output = new Float32Array(count);
    let offset = this.offset;
    for (let k = 0; k < count; k += 1) {
      const index = Math.floor(offset / this.to);
      const fraction = (offset - index * this.to) / this.to;
      const left = index < 0 ? this.previous : input[index];
      output[k] = left + (input[index + 1] - left) * fraction;
      offset += this.from;
    }

    this.offset = offset - length * this.to;
    this.previous = input[length - 1];
    return output;
  }
}
