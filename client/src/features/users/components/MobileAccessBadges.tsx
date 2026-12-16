import { StatusBadge } from '@/components/command-center';
import { useLanguage } from '@/i18n/useLanguage';
import { formatDateTime } from '@/lib/time';
import { mobileAccessBadges } from '../mobileAccess';
import type { MobileAccessView } from '../users.api';

export function MobileAccessBadges({ view }: { view: MobileAccessView | null }) {
  const { t, language } = useLanguage();
  const badges = mobileAccessBadges(view, new Date());
  if (badges.length === 0) return null;
  return (
    <>
      {badges.map((badge) => (
        <StatusBadge key={badge.key} tone={badge.tone}>
          {t(badge.key, badge.at ? { time: formatDateTime(badge.at, language) } : undefined)}
        </StatusBadge>
      ))}
    </>
  );
}
