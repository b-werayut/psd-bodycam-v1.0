import { Bell } from 'lucide-react';
import { useId, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { AlertInbox } from '@/features/alerts/AlertInbox';
import { useAlertCounts } from '@/features/alerts/alertQueries';
import { useOpenUserRequests } from '@/features/users/useOpenUserRequests';
import { useLanguage } from '@/i18n/useLanguage';
import { usePermission } from '@/lib/usePermission';

const BADGE_CAP = 99;

export function AlertBell() {
  const canView = usePermission('alerts:view');
  if (!canView) return null;
  return <AlertBellButton />;
}

function AlertBellButton() {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const counts = useAlertCounts();
  const requests = useOpenUserRequests();
  const count = (counts.data?.new ?? 0) + requests.count;
  const label = count > 0 ? t('alerts.bellWithCount', { count }) : t('alerts.bell');

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={label}
          className="relative size-10 data-[state=open]:bg-accent data-[state=open]:text-accent-foreground [@media(pointer:coarse)]:size-11"
        >
          <Bell aria-hidden="true" className="size-[18px]" strokeWidth={1.5} />
          {count > 0 ? (
            <span
              aria-hidden="true"
              className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-xs font-semibold leading-none tabular-nums text-destructive-foreground ring-2 ring-card"
            >
              {count > BADGE_CAP ? `${BADGE_CAP}+` : count}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-labelledby={titleId}
        className="operations-theme flex max-h-[min(34rem,var(--radix-popover-content-available-height))] w-[26rem] flex-col overflow-hidden"
      >
        <AlertInbox titleId={titleId} onClose={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}
