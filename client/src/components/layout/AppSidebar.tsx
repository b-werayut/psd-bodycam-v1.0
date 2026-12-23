import { BrandMark } from '@/components/BrandMark';
import { useLanguage } from '@/i18n/useLanguage';
import { NAV_GROUPS, visibleNavItems } from '@/app/nav';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import { SidebarNav } from './SidebarNav';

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
        'overflow-hidden border-border bg-card text-foreground',
        isDrawer
          ? 'flex h-full w-full flex-col'
          : 'desktop-sidebar hidden min-h-0 shrink-0 flex-col border-r lg:flex lg:w-[232px]',
      )}
    >
      <BrandMark />
      <nav
        aria-label={t('navigation.label')}
        className="scrollbar-none flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pb-2 pt-3"
      >
        {visibleGroups.length > 0 ? (
          <SidebarNav
            groups={visibleGroups}
            drawer={isDrawer}
            onNavigate={onNavigate}
          />
        ) : null}
      </nav>
      <footer className="mx-4 shrink-0 border-t border-border py-3 text-center text-caption text-muted-foreground">
        © 2026 NetWorklink Co., Ltd.
      </footer>
    </aside>
  );
}
