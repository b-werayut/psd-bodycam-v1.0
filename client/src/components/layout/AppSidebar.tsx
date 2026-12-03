import { BrandMark } from '@/components/BrandMark';
import { useLanguage } from '@/i18n/useLanguage';
import { NAV_GROUPS, visibleNavItems } from '@/app/nav';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import { BranchedNav } from './BranchedNav';

const BRANCHED_ROW_HEIGHT = { desktop: 40, drawer: 44 };

export interface AppSidebarProps {
  variant?: 'desktop' | 'drawer';
  onNavigate?: () => void;
}

export function AppSidebar({
  variant = 'desktop',
  onNavigate,
}: AppSidebarProps) {
  const permissions = useAuthStore((state) => state.user?.permissions);
  const roleCode = useAuthStore((state) => state.user?.roleCode);
  const items = visibleNavItems(permissions, roleCode);
  const { t } = useLanguage();
  const isDrawer = variant === 'drawer';
  const visibleGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: items.filter((item) => item.group === group.id),
  })).filter((group) => group.items.length > 0);

  return (
    <aside
      data-variant={variant}
      className={cn(
        'overflow-hidden border-sidebar-hover bg-sidebar text-sidebar-foreground',
        isDrawer
          ? 'flex h-full w-full flex-col'
          : 'hidden min-h-dvh shrink-0 flex-col border-r lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-[232px] lg:self-start',
      )}
    >
      <BrandMark />
      <nav
        aria-label={t('navigation.label')}
        className="scrollbar-none flex min-h-0 flex-1 flex-col overflow-y-auto px-3 py-2"
      >
        {visibleGroups.length > 0 ? (
          <BranchedNav
            groups={visibleGroups}
            rowHeight={BRANCHED_ROW_HEIGHT[variant]}
            onNavigate={onNavigate}
          />
        ) : null}
      </nav>
    </aside>
  );
}
