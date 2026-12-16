const PIN_PATTERN = /^\d{6}$/;

export function isPinFormat(pin: string): boolean {
  return PIN_PATTERN.test(pin);
}

function stepsBy(pin: string, step: number): boolean {
  for (let i = 1; i < pin.length; i++) {
    if ((Number(pin[i - 1]) + step + 10) % 10 !== Number(pin[i])) return false;
  }
  return true;
}

export function isWeakPin(pin: string): boolean {
  return stepsBy(pin, 0) || stepsBy(pin, 1) || stepsBy(pin, -1);
}
