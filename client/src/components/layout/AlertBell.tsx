import { Bell } from 'lucide-react';
import { Link } from 'react-router-dom';

import { Button } from '@/components/ui/button';
import { useAlertCounts } from '@/features/alerts/alertQueries';
import { useActivationRequests } from '@/features/users/activationQueries';
import { useSetupCodeRequests } from '@/features/users/setupCodeRequestQueries';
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
  const counts = useAlertCounts();
  const activation = useActivationRequests();
  const setupCode = useSetupCodeRequests();
  const count =
    (counts.data?.new ?? 0) +
    (activation.data?.data.length ?? 0) +
    (activation.data?.awaitingCode.length ?? 0) +
    (setupCode.data?.length ?? 0);
  const label = count > 0 ? t('alerts.bellWithCount', { count }) : t('alerts.bell');

  return (
    <Button
      asChild
      variant="ghost"
      size="icon"
      className="relative size-10 [@media(pointer:coarse)]:size-11"
    >
      <Link viewTransition to="/notifications?status=1" aria-label={label}>
        <Bell aria-hidden="true" size={18} strokeWidth={1.5} />
        {count > 0 ? (
          <span
            aria-hidden="true"
            className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-xs font-semibold leading-none tabular-nums text-destructive-foreground ring-2 ring-card"
          >
            {count > BADGE_CAP ? `${BADGE_CAP}+` : count}
          </span>
        ) : null}
      </Link>
    </Button>
  );
}
