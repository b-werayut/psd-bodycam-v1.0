import { useEffect, useRef, useState, type ReactNode } from 'react';

import { LiveStreamDialog } from '@/features/streaming/components/LiveStreamDialog';
import type { LiveTarget } from '@/features/streaming/livePlayer';
import { deviceCodeSchema } from '@/lib/deviceIdentity';
import { WorkOrderLiveCameraLocation } from './WorkOrderLiveCameraLocation';
import type { WorkOrderCamera } from './workOrders.api';

type Watching = LiveTarget & { deviceId: string | null };

export function useWorkOrderLiveWatch(): {
  onWatch: (camera: WorkOrderCamera & { deviceCode: string }, trigger: HTMLElement) => void;
  liveDialog: ReactNode;
} {
  const [watching, setWatching] = useState<Watching | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const open = watching !== null;
  useEffect(() => {
    if (open) return undefined;
    const trigger = triggerRef.current;
    if (!trigger) return undefined;
    triggerRef.current = null;
    const timer = window.setTimeout(() => { if (trigger.isConnected) trigger.focus(); }, 0);
    return () => window.clearTimeout(timer);
  }, [open]);
  const onWatch = (camera: WorkOrderCamera & { deviceCode: string }, trigger: HTMLElement) => {
    const code = deviceCodeSchema.safeParse(camera.deviceCode);
    if (!code.success) return;
    triggerRef.current = trigger;
    setWatching({ deviceId: camera.deviceId, deviceCode: code.data, deviceName: camera.name });
  };
  const liveDialog = watching ? (
    <LiveStreamDialog
      device={watching}
      onClose={() => setWatching(null)}
      locationPanel={<WorkOrderLiveCameraLocation deviceId={watching.deviceId} />}
    />
  ) : null;
  return { onWatch, liveDialog };
}
