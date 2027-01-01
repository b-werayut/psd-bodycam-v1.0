import { useDocumentTitle } from '@/lib/useDocumentTitle';
import { Link } from 'react-router-dom';

import { buttonVariants } from '@/components/ui/button';
import { useLanguage } from '@/i18n/useLanguage';
import { cn } from '@/lib/utils';

export function NotFoundPage() {
  const { t } = useLanguage();
  useDocumentTitle(t('common.notFound.title'));
  return (
    <section className="mx-auto flex w-full max-w-xl flex-col items-center gap-2 py-16 text-center sm:py-24">
      <h1 className="text-heading font-semibold text-ink">{t('common.notFound.title')}</h1>
      <p className="max-w-[48ch] text-control text-muted-foreground">{t('common.notFound.description')}</p>
      <Link viewTransition to="/" className={cn(buttonVariants(), 'mt-4')}>
        {t('common.notFound.backHome')}
      </Link>
    </section>
  );
}
