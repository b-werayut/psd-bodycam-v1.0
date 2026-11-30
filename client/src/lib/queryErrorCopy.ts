import type { Translate } from '@/i18n/LanguageProvider';
import { apiErrorOf } from './apiError';

export function queryErrorDescription(error: unknown, t: Translate): string {
  const info = apiErrorOf(error, t);
  return info.isNetwork ? t('common.checkConnection') : info.message;
}
