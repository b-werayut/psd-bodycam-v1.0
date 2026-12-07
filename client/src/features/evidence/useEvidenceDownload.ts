import { AxiosError } from 'axios';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ZodError } from 'zod';

import { useLanguage } from '@/i18n/useLanguage';
import { API_BASE } from '@/lib/apiClient';
import { apiErrorCode, backendMessage } from '@/lib/apiError';
import {
  resolveDownloadUrl,
  stateOfStatus,
  triggerBrowserDownload,
} from './evidenceDownload';
import {
  evidenceExportsApi,
  type EvidenceExportRequest,
  type EvidenceExportView,
} from './evidenceExports.api';

export const POLL_MS = 2000;

const errorStatus = (e: unknown): number | null => (e instanceof AxiosError ? (e.response?.status ?? null) : null);

type ExportState =
  | { state: 'idle'; view: null }
  | { state: 'queued' | 'processing' | 'ready'; view: EvidenceExportView }
  | { state: 'failed'; view: EvidenceExportView | null }
  | { state: 'expired'; view: EvidenceExportView | null };

export function useEvidenceDownload(fileName: string) {
  const { t } = useLanguage();
  const [current, setCurrent] = useState<ExportState>({ state: 'idle', view: null });
  const [error, setError] = useState<string | null>(null);
  const [requesting, setRequesting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [tick, setTick] = useState(0);
  const epoch = useRef(0);

  const apply = useCallback((next: EvidenceExportView) => {
    const state = stateOfStatus(next.status);
    setCurrent({ state, view: next });
    setError(state === 'failed' ? next.errorMessage : null);
  }, []);

  const { state, view } = current;
  const pending = state === 'queued' || state === 'processing' ? view : null;
  useEffect(() => {
    if (pending === null) return;
    const mine = epoch.current;
    const timer = window.setTimeout(() => {
      evidenceExportsApi
        .get(pending.id)
        .then((next) => {
          if (epoch.current !== mine) return;
          apply(next);
          setTick((n) => n + 1);
        })
        .catch((e: unknown) => {
          if (epoch.current !== mine) return;
          const status = errorStatus(e);
          if (status === 404) {
            setCurrent({ state: 'expired', view: pending });
            return;
          }
          if (status === 401 || status === 403 || e instanceof ZodError) {
            setError(backendMessage(e) ?? t('evidence.download.requestFailed'));
            setCurrent({ state: 'failed', view: pending });
            return;
          }
          setTick((n) => n + 1);
        });
    }, POLL_MS);
    return () => window.clearTimeout(timer);
  }, [pending, tick, apply, t]);

  useEffect(
    () => () => {
      epoch.current += 1;
    },
    [],
  );

  const reset = useCallback(() => {
    epoch.current += 1;
    setCurrent({ state: 'idle', view: null });
    setError(null);
    setRequesting(false);
    setDownloading(false);
  }, []);

  const request = useCallback(
    (range: EvidenceExportRequest) => {
      epoch.current += 1;
      const mine = epoch.current;
      setError(null);
      setCurrent({ state: 'idle', view: null });
      setDownloading(false);
      setRequesting(true);
      evidenceExportsApi
        .request(range)
        .then((next) => {
          if (epoch.current === mine) apply(next);
        })
        .catch((e: unknown) => {
          if (epoch.current !== mine) return;
          setError(backendMessage(e) ?? t('evidence.download.requestFailed'));
          setCurrent({ state: 'failed', view: null });
        })
        .finally(() => {
          if (epoch.current === mine) setRequesting(false);
        });
    },
    [apply, t],
  );

  const download = useCallback(() => {
    if (current.state === 'idle' || current.state === 'failed' || current.state === 'expired') return;
    const mine = epoch.current;
    setDownloading(true);
    setError(null);
    evidenceExportsApi
      .ticket(current.view.id, fileName)
      .then((ticket) => {
        if (epoch.current !== mine) return;
        triggerBrowserDownload(resolveDownloadUrl(ticket.url, API_BASE), ticket.fileName);
      })
      .catch((e: unknown) => {
        if (epoch.current !== mine) return;
        const code = apiErrorCode(e);
        if (errorStatus(e) === 404 && (code === 'EXPORT_EXPIRED' || code === 'EXPORT_NOT_FOUND')) {
          setCurrent({ state: 'expired', view: current.view });
        } else if (code === 'EXPORT_NOT_READY' && current.state !== 'ready') {
          setCurrent((previous) => previous.state === 'queued' ? { ...previous, state: 'processing' } : previous);
        } else {
          setError(backendMessage(e) ?? t('evidence.download.ticketFailed'));
        }
      })
      .finally(() => {
        if (epoch.current === mine) setDownloading(false);
      });
  }, [current, fileName, t]);

  return {
    ...current,
    progress: state === 'ready' ? 100 : Math.max(0, Math.min(100, view?.progress ?? 0)),
    error,
    requesting,
    downloading,
    request,
    download,
    reset,
  };
}
