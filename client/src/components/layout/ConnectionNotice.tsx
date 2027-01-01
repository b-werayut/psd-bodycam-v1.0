import { useEffect, useState, useSyncExternalStore } from 'react';
import { WifiOff } from 'lucide-react';

import { useLanguage } from '@/i18n/useLanguage';
import { useRealtime } from '@/providers/RealtimeProvider';

const RECONNECT_GRACE_MS = 10_000;

function watchNetwork(onChange: () => void) {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
}

const hasNetwork = () => navigator.onLine;

function useLostFor(connected: boolean, graceMs: number) {
  const [lost, setLost] = useState(false);
  useEffect(() => {
    if (connected) return;
    const timer = setTimeout(() => setLost(true), graceMs);
    return () => {
      clearTimeout(timer);
      setLost(false);
    };
  }, [connected, graceMs]);
  return lost;
}

export function ConnectionNotice() {
  const { t } = useLanguage();
  const { connected } = useRealtime();
  const online = useSyncExternalStore(watchNetwork, hasNetwork);
  const lost = useLostFor(connected, RECONNECT_GRACE_MS);
  const problem = online ? (lost ? 'lost' : null) : 'offline';

  return (
    <div role="status" className="shrink-0">
      {problem ? (
        <div className="flex items-start gap-2 border-b border-border bg-warning-soft px-4 py-2 text-control text-warning-foreground sm:px-5 xl:px-6">
          <WifiOff aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <p className="min-w-0 text-pretty">
            <span className="font-medium">{t(`app.connection.${problem}.title`)}</span>{' '}
            {t(`app.connection.${problem}.description`)}
          </p>
        </div>
      ) : null}
    </div>
  );
}
