import { useLanguage } from '@/i18n/useLanguage';
import { cn } from '@/lib/utils';

export function CameraGroupHeading({ count, as: Heading = 'h2', className }: {
  count: number;
  as?: 'h2' | 'h3';
  className?: string;
}) {
  const { t } = useLanguage();
  return (
    <div className={cn('flex items-baseline justify-between gap-2 border-b border-border py-2.5 short-panel:py-1.5', className)}>
      <Heading className="min-w-0 truncate text-caption font-semibold text-ink">{t('tracking.directory.group')}</Heading>
      <span className="shrink-0 text-caption tabular-nums text-muted-foreground">{t('tracking.directory.count', { n: count })}</span>
    </div>
  );
}
