export function installBigIntJson(): void {
  Object.assign(BigInt.prototype, {
    toJSON(this: bigint): string {
      return this.toString();
    },
  });
}
