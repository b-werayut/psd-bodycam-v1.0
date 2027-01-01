import { Button } from '@/components/ui/button';
import { useLanguage } from '@/i18n/useLanguage';
import { cn } from '@/lib/utils';

const LANGUAGE_OPTIONS = [
  {
    language: 'th',
    shortLabel: 'TH',
    selectedLabel: 'language.thaiSelected',
    actionLabel: 'language.switchToThai',
  },
  {
    language: 'en',
    shortLabel: 'EN',
    selectedLabel: 'language.englishSelected',
    actionLabel: 'language.switchToEnglish',
  },
] as const;

type LanguageSwitcherSurface = 'default' | 'glass';

const SURFACE: Record<LanguageSwitcherSurface, { track: string; indicator: string; option: string }> = {
  default: {
    track: 'rounded-lg bg-muted p-0.5',
    indicator: 'left-0.5 top-0.5 h-8 w-9 rounded-md bg-card shadow-sm dark:bg-surface-pressed',
    option: 'rounded-md font-medium aria-[pressed=true]:ring-0 aria-[pressed=true]:focus-visible:ring-2 [@media(pointer:fine)]:h-8 [@media(pointer:fine)]:w-9',
  },
  glass: {
    track: 'rounded-full border border-border bg-muted p-px',
    indicator: 'left-px top-px size-9 rounded-full bg-background shadow-[var(--shadow-low)]',
    option: 'rounded-full font-semibold',
  },
};

export function LanguageSwitcher({ surface = 'default' }: { surface?: LanguageSwitcherSurface } = {}) {
  const { language, setLanguage, t } = useLanguage();
  const style = SURFACE[surface];

  return (
    <div
      role="group"
      aria-label={t('language.choose')}
      className={cn('relative isolate flex shrink-0 items-center gap-0', style.track)}
    >
      <span
        data-slot="language-indicator"
        data-language={language}
        data-surface={surface}
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute z-0 transition-transform duration-slow motion-reduce:transition-none [@media(pointer:coarse)]:size-11',
          style.indicator,
          language === 'en'
            ? 'translate-x-9 [@media(pointer:coarse)]:translate-x-11'
            : 'translate-x-0',
        )}
      />
      {LANGUAGE_OPTIONS.map((option) => {
        const selected = language === option.language;
        const label = t(selected ? option.selectedLabel : option.actionLabel);

        return (
          <Button
            key={option.language}
            type="button"
            variant="ghost"
            size="icon"
            aria-label={label}
            data-tooltip={undefined}
            aria-pressed={selected}
            onClick={() => setLanguage(option.language)}
            className={cn(
              'relative z-10 bg-transparent p-0 text-xs shadow-none hover:bg-transparent active:bg-transparent focus-visible:ring-offset-0',
              style.option,
              selected
                ? 'text-foreground'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {option.shortLabel}
          </Button>
        );
      })}
    </div>
  );
}
