const METERS_PER_KILOMETRE = 1000;
const SECONDS_PER_MINUTE = 60;
const groupedInteger = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

export function distanceText(meters: number): string {
  const total = Math.max(0, Math.round(meters));
  if (total < METERS_PER_KILOMETRE) return `${total} ม.`;
  const kilometres = Math.floor(total / METERS_PER_KILOMETRE);
  const rest = total % METERS_PER_KILOMETRE;
  const head = `${groupedInteger.format(kilometres)} กม.`;
  return rest === 0 ? head : `${head} ${rest} ม.`;
}

export function durationText(seconds: number): string {
  const minutes = Math.floor(seconds / SECONDS_PER_MINUTE);
  const rest = seconds % SECONDS_PER_MINUTE;
  const parts = [minutes > 0 ? `${minutes} นาที` : null, rest > 0 || minutes === 0 ? `${rest} วินาที` : null];
  return parts.filter((part) => part !== null).join(' ');
}
