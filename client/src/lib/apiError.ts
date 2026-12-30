import { isAxiosError } from 'axios';
import { z } from 'zod';

import type { Translate } from '@/i18n/LanguageProvider';

export const ACCOUNT_CHANGED = 'ERR_ACCOUNT_CHANGED';

export type ApiErrorInfo = {
  status: number | null;
  code: string | null;
  message: string;
  correlationId: string | null;
  details: unknown;
  isNetwork: boolean;
};

const errorBodySchema = z.object({
  code: z.unknown().optional(),
  message: z.unknown().optional(),
  correlationId: z.unknown().optional(),
  details: z.unknown().optional(),
});

const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

function errorBody(value: unknown) {
  const parsed = errorBodySchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

export function apiErrorCode(error: unknown): string | null {
  return isAxiosError<unknown>(error) ? str(errorBody(error.response?.data)?.code) : null;
}

function messageOf(value: unknown): string | null {
  return Array.isArray(value) ? str(value.filter((item) => typeof item === 'string').join(' · ')) : str(value);
}

function fallbackMessageKey(isNetwork: boolean) {
  return isNetwork ? 'common.error.network' : 'common.error.generic';
}

export function apiErrorOf(error: unknown, t: Translate): ApiErrorInfo {
  if (!isAxiosError<unknown>(error)) {
    return {
      status: null,
      code: null,
      message: t('common.error.generic'),
      correlationId: null,
      details: null,
      isNetwork: false,
    };
  }
  const isNetwork = !error.response;
  const body = errorBody(error.response?.data);
  const message =
    error.code === ACCOUNT_CHANGED
      ? t('common.error.accountChanged')
      : (messageOf(body?.message) ?? t(fallbackMessageKey(isNetwork)));
  return {
    status: error.response?.status ?? null,
    code: str(body?.code),
    message,
    correlationId: str(body?.correlationId),
    details: body?.details ?? null,
    isNetwork,
  };
}

export function isClientError(error: unknown): boolean {
  const status = isAxiosError<unknown>(error) ? error.response?.status : undefined;
  return status !== undefined && status >= 400 && status < 500;
}

export function backendMessage(error: unknown): string | null {
  return isAxiosError<unknown>(error) ? messageOf(errorBody(error.response?.data)?.message) : null;
}
