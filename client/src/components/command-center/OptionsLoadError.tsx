import { Button } from '@/components/ui/button';
import { useLanguage } from '@/i18n/useLanguage';

export function OptionsLoadError({ onRetry }: { onRetry: () => void }) {
  const { t } = useLanguage();
  return (
    <span className="flex flex-wrap items-center gap-x-2">
      {t('common.optionsLoadFailed')}
      <Button type="button" variant="link" size="sm" className="px-0" onClick={onRetry}>
        {t('common.retry')}
      </Button>
    </span>
  );
}
