import { Copy } from 'lucide-react';

import { actionToast } from '@/components/ui/action-toast';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/i18n/useLanguage';
import { cn } from '@/lib/utils';

const formatCoordinates = (lat: number, lng: number) => `${lat.toFixed(6)}, ${lng.toFixed(6)}`;

export function CoordinatesCopy({ lat, lng, label, className }: {
  lat: number;
  lng: number;
  label: string;
  className?: string | undefined;
}) {
  const { t } = useLanguage();
  const text = formatCoordinates(lat, lng);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      actionToast.success(t('tracking.card.copySuccess'));
    } catch {
      actionToast.error(t('tracking.card.copyFailed'));
    }
  };
  return (
    <span className={cn('flex min-w-0 items-center gap-1', className)}>
      <span className="nwl-mono min-w-0 flex-1 break-words text-caption">{text}</span>
      <Button type="button" variant="ghost" size="icon" className="relative shrink-0 text-muted-foreground [@media(pointer:fine)]:size-7"
        aria-label={t('tracking.history.copyCoordinatesOf', { point: label })} data-tooltip={t('tracking.card.copyCoordinates')}
        onClick={() => void copy()}>
        <Copy aria-hidden="true" />
      </Button>
    </span>
  );
}
