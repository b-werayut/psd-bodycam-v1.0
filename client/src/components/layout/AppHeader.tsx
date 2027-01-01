import { ChevronDown, KeyRound, LogOut, Menu } from 'lucide-react';
import { useEffect, useState } from 'react';

import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { DialogTrigger } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ChangePasswordDialog } from '@/features/auth/ChangePasswordDialog';
import { useLogout } from '@/features/auth/useLogout';
import { formatDayMonth, formatTime } from '@/lib/time';
import { useAuthStore } from '@/stores/authStore';
import { useLanguage } from '@/i18n/useLanguage';
import { AlertBell } from './AlertBell';
import { Breadcrumb } from './Breadcrumb';
import { LanguageSwitcher } from './LanguageSwitcher';
import { ThemeToggle } from './ThemeToggle';

function HeaderClock() {
  const { language } = useLanguage();
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const updateNow = () => setNow(new Date());
    const intervalId = window.setInterval(updateNow, 30_000);
    window.addEventListener('focus', updateNow);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', updateNow);
    };
  }, []);

  const time = formatTime(now, language);
  const date = formatDayMonth(now, language);

  return (
    <time
      role="timer"
      dateTime={now.toISOString()}
      className="mr-1.5 hidden shrink-0 items-baseline gap-2 md:flex"
    >
      <span className="text-control font-medium tabular-nums text-foreground">{time}</span>
      <span className="text-caption text-muted-foreground">{date}</span>
    </time>
  );
}

export function AppHeader() {
  const user = useAuthStore((state) => state.user);
  const { t } = useLanguage();
  const roleName = user?.roleName || user?.roleCode || '';
  const name = [user?.firstName, user?.lastName].filter(Boolean).join(' ').trim();
  const displayName = name || user?.username || t('header.userFallback');
  const initial = Array.from(displayName)[0]?.toLocaleUpperCase() ?? '?';
  const emailLine = user?.email?.trim() || '-';

  const onLogout = useLogout();
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);

  return (
    <header className="sticky top-0 z-header flex min-h-14 items-center gap-1 border-b border-border bg-card px-2 sm:gap-3 sm:px-5 xl:px-6">
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('header.openMenu')}
          data-tooltip={undefined}
          className="shrink-0 lg:hidden"
        >
          <Menu aria-hidden="true" className="size-[18px]" />
        </Button>
      </DialogTrigger>
      <Breadcrumb />
      <div className="flex-1" />
      <div className="flex shrink-0 items-center gap-1">
        <HeaderClock />
        <AlertBell />
        <ThemeToggle />
        <LanguageSwitcher />
      </div>
      <span aria-hidden="true" className="hidden h-5 w-px shrink-0 bg-border sm:block" />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={t('header.userMenu', { username: user?.username ?? '' })}
            className="group flex min-h-10 shrink-0 items-center justify-center gap-2.5 rounded-lg p-1 text-control transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none lg:pr-2 [@media(pointer:coarse)]:min-h-11"
          >
            <Avatar className="size-8 [@media(pointer:coarse)]:size-9">
              <AvatarFallback className="bg-primary text-control font-medium text-primary-foreground">
                {initial}
              </AvatarFallback>
            </Avatar>
            <span className="hidden min-w-0 max-w-[12rem] text-left lg:block">
              <span className="block truncate leading-[1.125rem] font-medium">{displayName}</span>
              <span className="block truncate text-caption leading-4 text-muted-foreground">
                {emailLine}
              </span>
            </span>
            <ChevronDown
              aria-hidden="true"
              className="hidden size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none lg:block"
            />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="operations-theme w-60 max-w-[calc(100vw-1.5rem)]"
        >
          <DropdownMenuGroup>
            <DropdownMenuLabel className="flex flex-col py-2 font-normal">
              <span className="truncate text-control font-semibold text-ink">{displayName}</span>
              <span className="truncate text-caption text-muted-foreground">{roleName}</span>
            </DropdownMenuLabel>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            {user?.hasPassword === true ? (
              <DropdownMenuItem onClick={() => setChangePasswordOpen(true)}>
                <KeyRound aria-hidden="true" />
                {t('header.changePassword')}
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem
              onClick={onLogout}
              className="text-destructive focus:bg-destructive-soft focus:text-destructive-ink"
            >
              <LogOut aria-hidden="true" />
              {t('header.logout')}
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <ChangePasswordDialog open={changePasswordOpen} onOpenChange={setChangePasswordOpen} />
    </header>
  );
}
