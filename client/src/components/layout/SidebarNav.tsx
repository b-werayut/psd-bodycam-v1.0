import { NavLink } from 'react-router-dom';

import type { NavGroupId, NavItem } from '@/app/nav';
import type { TranslationKey } from '@/i18n/locales/th';
import { useLanguage } from '@/i18n/useLanguage';
import { cn } from '@/lib/utils';

export type SidebarGroup = { id: NavGroupId; labelKey: TranslationKey; items: NavItem[] };

interface SidebarNavProps {
  groups: SidebarGroup[];
  drawer?: boolean;
  onNavigate?: (() => void) | undefined;
}

export function SidebarNav({ groups, drawer, onNavigate }: SidebarNavProps) {
  const { t } = useLanguage();
  const row = cn(
    'flex items-center gap-3 rounded-md px-3.5 py-1.5 text-control',
    drawer ? 'min-h-11' : 'min-h-10 [@media(pointer:coarse)]:min-h-11',
  );

  return (
    <div className="sidebar-groups flex shrink-0 flex-col gap-4 pb-3 [@media(max-height:810px)]:gap-2">
      {groups.map(group => (
        <div key={group.id}>
          <h2 className="px-2.5 pb-1.5 pt-2 text-control font-semibold text-ink [@media(max-height:810px)]:pt-1">{t(group.labelKey)}</h2>
          {group.items.map(item => {
            const label = t(item.labelKey);
            const content = (
              <>
                <item.icon aria-hidden="true" size={16} strokeWidth={1.5} className="shrink-0" />
                <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
              </>
            );
            if (!item.to) {
              return (
                <span key={item.labelKey} role="link" aria-disabled="true"
                  aria-label={t('navigation.itemUnavailable', { label })}
                  title={t('navigation.unavailable')} className={cn(row, 'text-sidebar-disabled')}>
                  {content}
                </span>
              );
            }
            return (
              <NavLink key={item.labelKey} viewTransition to={item.to} end={item.end ?? false}
                onClick={onNavigate} aria-label={label}
                className={cn(
                  row,
                  'transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring motion-reduce:transition-none',
                  'aria-[current=page]:bg-sidebar-active aria-[current=page]:font-semibold aria-[current=page]:text-sidebar-active-foreground aria-[current=page]:shadow-[inset_4px_0_oklch(var(--brand-accent))]',
                )}>
                {content}
              </NavLink>
            );
          })}
        </div>
      ))}
    </div>
  );
}
