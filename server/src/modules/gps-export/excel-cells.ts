const BANGKOK_OFFSET_MS = 7 * 3_600_000;
const DAY_MS = 86_400_000;
const DAY_SECONDS = 86_400;

export function excelDateTimeCells(at: Date): { date: Date; time: number } {
  const bangkokMs = at.getTime() + BANGKOK_OFFSET_MS;
  const dayStartMs = Math.floor(bangkokMs / DAY_MS) * DAY_MS;
  const secondOfDay = Math.floor((bangkokMs - dayStartMs) / 1000);
  return { date: new Date(dayStartMs), time: secondOfDay / DAY_SECONDS };
}
