export const SUPPORTED_LANGUAGES = ['th', 'en'] as const;

export type Language = (typeof SUPPORTED_LANGUAGES)[number];

export type TranslationParams = Record<string, string | number>;

export function isLanguage(value: unknown): value is Language {
  return SUPPORTED_LANGUAGES.some((language) => language === value);
}
