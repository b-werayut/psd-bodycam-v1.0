import type { ReactNode } from 'react';

export function RequestRow({ name, details, actions }: {
  name: string;
  details: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <li className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 [overflow-wrap:anywhere]">
        <span className="block text-control font-semibold text-ink">{name}</span>
        <span className="flex flex-wrap gap-x-4 text-caption tabular-nums text-muted-foreground">{details}</span>
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap gap-2 max-sm:[&>button]:flex-1">{actions}</div> : null}
    </li>
  );
}
