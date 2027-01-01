import { StatusBadge } from '@/components/command-center';
import type { Language, TranslationParams } from '@/i18n/types';
import { useLanguage } from '@/i18n/useLanguage';
import { formatDateTime } from '@/lib/time';
import { mobileAccessBadges, type MobileAccessBadge } from '../mobileAccess';
import type { MobileAccessView } from '../users.api';

function badgeParams(badge: MobileAccessBadge, language: Language): TranslationParams | undefined {
  if (badge.at) return { time: formatDateTime(badge.at, language) };
  if (badge.count !== undefined) return { count: badge.count };
  return undefined;
}

export function MobileAccessBadges({ view }: { view: MobileAccessView | null }) {
  const { t, language } = useLanguage();
  const badges = mobileAccessBadges(view);
  if (badges.length === 0) return null;
  return (
    <>
      {badges.map((badge) => (
        <StatusBadge key={badge.key} tone={badge.tone} tint="attention">
          {t(badge.key, badgeParams(badge, language))}
        </StatusBadge>
      ))}
    </>
  );
}
