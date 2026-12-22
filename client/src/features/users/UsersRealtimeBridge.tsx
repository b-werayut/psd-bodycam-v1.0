import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import { actionToast } from '@/components/ui/action-toast';
import type { Translate } from '@/i18n/LanguageProvider';
import { useLanguage } from '@/i18n/useLanguage';
import { useAppNavigate } from '@/lib/useAppNavigate';
import { usePermission } from '@/lib/usePermission';
import { ALERT_REQUESTS_PATH } from '@/features/alerts/alertQueries';
import { useRealtime } from '@/providers/RealtimeProvider';
import { ACTIVATION_REQUESTS_KEY } from './activationQueries';
import { SETUP_CODE_REQUESTS_KEY } from './setupCodeRequestQueries';
import { USERS_REQUESTS_PATH } from './usersTab';

const DEBOUNCE_MS = 500;

type Requester = { displayName: string; employeeCode: string | null; deviceName: string | null };

export function requesterSummary({ displayName, employeeCode, deviceName }: Requester, t: Translate): string | undefined {
  const parts = [
    displayName,
    employeeCode ? `${t('users.activation.employeeCode')} ${employeeCode}` : '',
    deviceName ? `${t('users.activation.device')} ${deviceName}` : '',
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

export function setupRequesterSummary({ displayName, username }: { displayName: string; username: string }): string | undefined {
  const parts = [...new Set([displayName, username].filter(Boolean))];
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

export function UsersRealtimeBridge(): null {
  const { connected, subscribe } = useRealtime();
  const queryClient = useQueryClient();
  const navigate = useAppNavigate();
  const { t } = useLanguage();
  const canViewAlerts = usePermission('alerts:view');
  const canManage = usePermission('users:manage');
  const resendTarget = canViewAlerts ? ALERT_REQUESTS_PATH : USERS_REQUESTS_PATH;
  const wasConnected = useRef(connected);

  useEffect(() => {
    const refresh = () => {
      void queryClient.invalidateQueries({ queryKey: ['users'] });
      void queryClient.invalidateQueries({ queryKey: ['user-devices'] });
      if (canManage) {
        void queryClient.invalidateQueries({ queryKey: ACTIVATION_REQUESTS_KEY });
        void queryClient.invalidateQueries({ queryKey: SETUP_CODE_REQUESTS_KEY });
      }
    };
    if (connected && !wasConnected.current) refresh();
    wasConnected.current = connected;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = subscribe('users:changed', () => {
      clearTimeout(timer);
      timer = setTimeout(refresh, DEBOUNCE_MS);
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, [connected, subscribe, queryClient, canManage]);

  useEffect(() => {
    if (!canManage) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let setupCodeTimer: ReturnType<typeof setTimeout> | undefined;
    const offSetupCode = subscribe('users:setup-code-requested', (requester) => {
      actionToast.alert(t('users.setupRequest.requestedToast'), setupRequesterSummary(requester), {
        label: t('users.activation.viewRequests'),
        onClick: () => navigate(USERS_REQUESTS_PATH),
      });
      clearTimeout(setupCodeTimer);
      setupCodeTimer = setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: ['users'] });
        void queryClient.invalidateQueries({ queryKey: SETUP_CODE_REQUESTS_KEY });
      }, DEBOUNCE_MS);
    });
    const off = subscribe('users:activation-requested', (requester) => {
      const resend = requester.kind === 'resend';
      actionToast.alert(
        t(resend ? 'users.activation.resentToast' : 'users.activation.requestedToast'),
        requesterSummary(requester, t),
        {
          label: t(resend ? 'users.activation.viewNotices' : 'users.activation.viewRequests'),
          onClick: () => navigate(resend ? resendTarget : USERS_REQUESTS_PATH),
        },
      );
      clearTimeout(timer);
      timer = setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: ['users'] });
        void queryClient.invalidateQueries({ queryKey: ACTIVATION_REQUESTS_KEY });
      }, DEBOUNCE_MS);
    });
    return () => {
      off();
      offSetupCode();
      clearTimeout(timer);
      clearTimeout(setupCodeTimer);
    };
  }, [subscribe, queryClient, navigate, t, resendTarget, canManage]);

  return null;
}
