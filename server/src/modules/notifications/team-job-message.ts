const BANGKOK_OFFSET_MS = 7 * 3_600_000;
const BODY_MAX = 500;
const TITLE = 'ใบงานใหม่ของทีม';

const two = (n: number) => String(n).padStart(2, '0');

function bangkokDateTime(at: Date): string {
  const d = new Date(at.getTime() + BANGKOK_OFFSET_MS);
  return `${two(d.getUTCDate())}/${two(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
}

export function teamJobMessage(input: { workOrderNo: string; title: string; plannedStartAt: Date | null }): {
  title: string;
  body: string;
} {
  const start = input.plannedStartAt ? ` · เริ่ม ${bangkokDateTime(input.plannedStartAt)}` : '';
  const body = `${input.workOrderNo} · ${input.title}${start}`;
  return { title: TITLE, body: body.slice(0, BODY_MAX) };
}
