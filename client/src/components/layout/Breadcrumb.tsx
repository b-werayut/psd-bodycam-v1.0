import { ChevronRight } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';

import { useLanguage } from '@/i18n/useLanguage';
import { isNavItemActive, NAV_ITEMS, type NavItem } from '@/app/nav';

export function Breadcrumb() {
  const { pathname } = useLocation();
  const { t } = useLanguage();

  const home = { label: t('breadcrumb.home'), to: '/' };
  const match = NAV_ITEMS.filter(
    (item): item is NavItem & { to: string } =>
      !!item.to && item.to !== '/' && isNavItemActive(item, pathname),
  ).sort((a, b) => b.to.length - a.to.length)[0];

  const trail = match
    ? [home, { label: t(match.labelKey), to: match.to }]
    : [home];

  return (
    <nav aria-label={t('breadcrumb.label')} className="min-w-0 max-[439px]:sr-only">
      <ol className="flex min-w-0 items-center gap-1 text-control text-muted-foreground">
        {trail.map((crumb, index) => {
          const isCurrent = index === trail.length - 1;
          return (
            <li key={crumb.to} className={isCurrent ? 'flex min-w-0 items-center gap-1' : 'hidden min-w-0 items-center gap-1 sm:flex'}>
              {index > 0 ? (
                <ChevronRight aria-hidden="true" className="hidden size-3.5 shrink-0 sm:block" />
              ) : null}
              {isCurrent ? (
                <span aria-current="page" className="truncate font-medium text-ink">
                  {crumb.label}
                </span>
              ) : (
                <Link viewTransition
                  to={crumb.to}
                  className="block truncate rounded-sm py-0.5 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none [@media(pointer:coarse)]:py-3"
                >
                  {crumb.label}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
